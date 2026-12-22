import { describe, expect, it } from 'vitest';
import {
  callMessageBody,
  createChatService,
  sanitizeMessageText,
} from '../src/services/chat.service.js';
import { createRelationshipService } from '../src/services/relationship.service.js';
import { createFakeStore } from './helpers/chat-fakes.js';

const users = [
  { id: 12, firstName: 'Mem', lastName: 'Ber' },
  { id: 25, firstName: 'Gui', lastName: 'De' },
  { id: 99, firstName: 'Str', lastName: 'Anger' },
];

function setup() {
  const store = createFakeStore(users, [[12, 25]]);
  const relationships = createRelationshipService({ relationships: store.relationships });
  const chat = createChatService({ chat: store.chat, relationships, maxMessageLength: 50 });
  return { store, chat, relationships };
}

describe('sanitizeMessageText', () => {
  it('trims, strips control + bidi characters and keeps emoji/newlines', () => {
    expect(sanitizeMessageText('  hi\u0000 there\u202E 👋\r\nnext  ')).toBe('hi there 👋\nnext');
  });
  it('collapses long runs of blank lines', () => {
    expect(sanitizeMessageText('a\n\n\n\n\n\nb')).toBe('a\n\n\nb');
  });
});

describe('callMessageBody', () => {
  it('describes call outcomes', () => {
    expect(callMessageBody('video', 'missed', 0)).toBe('Missed video call');
    expect(callMessageBody('audio', 'rejected', 0)).toBe('Declined audio call');
    expect(callMessageBody('video', 'completed', 125)).toBe('Video call (2:05)');
  });
});

describe('chat service', () => {
  it('opens a conversation only between connected members', async () => {
    const { chat } = setup();
    const conv = await chat.openDirect(12, 25);
    expect(conv.otherUser.id).toBe(25);
    expect((await chat.openDirect(25, 12)).id).toBe(conv.id);
    await expect(chat.openDirect(12, 99)).rejects.toMatchObject({
      statusCode: 403,
      code: 'CHAT_NOT_ALLOWED',
    });
    await expect(chat.openDirect(12, 12)).rejects.toMatchObject({ statusCode: 400 });
    await expect(chat.openDirect(12, 404)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('sends, dedupes by clientMsgId and validates length', async () => {
    const { chat, store } = setup();
    const first = await chat.sendMessage(12, {
      toUserId: 25,
      text: ' hello ',
      clientMsgId: 'tmp-1',
    });
    expect(first.message.body).toBe('hello');
    expect(first.recipientId).toBe(25);
    const retry = await chat.sendMessage(12, {
      conversationId: first.message.conversationId,
      text: 'hello',
      clientMsgId: 'tmp-1',
    });
    expect(retry.duplicate).toBe(true);
    expect(store.state.messages).toHaveLength(1);
    await expect(
      chat.sendMessage(12, { toUserId: 25, text: 'x'.repeat(51) }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(chat.sendMessage(12, { toUserId: 25, text: ' \u0000 ' })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('blocks stop sending in both directions', async () => {
    const { chat, relationships } = setup();
    const { message } = await chat.sendMessage(12, { toUserId: 25, text: 'hi' });
    await relationships.block(25, 12);
    await expect(
      chat.sendMessage(12, { conversationId: message.conversationId, text: 'hey' }),
    ).rejects.toMatchObject({
      code: 'CHAT_NOT_ALLOWED',
    });
    await expect(
      chat.sendMessage(25, { conversationId: message.conversationId, text: 'hey' }),
    ).rejects.toMatchObject({
      code: 'CHAT_NOT_ALLOWED',
    });
  });

  it('hides conversations from non-participants (404)', async () => {
    const { chat } = setup();
    const { message } = await chat.sendMessage(12, { toUserId: 25, text: 'hi' });
    await expect(chat.getMessages(99, message.conversationId, { limit: 10 })).rejects.toMatchObject(
      { statusCode: 404 },
    );
  });

  it('paginates history with a cursor (oldest → newest per page)', async () => {
    const { chat } = setup();
    let conversationId = 0;
    for (let i = 1; i <= 5; i++) {
      conversationId = (await chat.sendMessage(12, { toUserId: 25, text: `m${i}` })).message
        .conversationId;
    }
    const page1 = await chat.getMessages(25, conversationId, { limit: 2 });
    expect(page1.messages.map((m) => m.body)).toEqual(['m4', 'm5']);
    const page2 = await chat.getMessages(25, conversationId, {
      before: page1.nextCursor!,
      limit: 2,
    });
    expect(page2.messages.map((m) => m.body)).toEqual(['m2', 'm3']);
    const page3 = await chat.getMessages(25, conversationId, {
      before: page2.nextCursor!,
      limit: 2,
    });
    expect(page3.messages.map((m) => m.body)).toEqual(['m1']);
    expect(page3.nextCursor).toBeNull();
  });

  it('tracks delivered/read receipts, unread counts and delete-for-me', async () => {
    const { chat } = setup();
    const a = await chat.sendMessage(12, { toUserId: 25, text: 'one' });
    const b = await chat.sendMessage(12, { toUserId: 25, text: 'two' });
    const conv = a.message.conversationId;
    expect((await chat.unreadTotal(25)).unreadTotal).toBe(2);

    await chat.markDelivered(25, conv, a.message.id);
    let mine = await chat.getMessages(12, conv, { limit: 10 });
    expect(mine.messages.map((m) => m.status)).toEqual(['delivered', 'sent']);

    const receipt = await chat.markRead(25, conv);
    expect(receipt).toMatchObject({ userId: 25, otherUserId: 12, messageId: b.message.id });
    mine = await chat.getMessages(12, conv, { limit: 10 });
    expect(mine.messages.map((m) => m.status)).toEqual(['read', 'read']);
    expect((await chat.unreadTotal(25)).unreadTotal).toBe(0);

    await chat.deleteForMe(25, a.message.id);
    expect((await chat.getMessages(25, conv, { limit: 10 })).messages.map((m) => m.body)).toEqual([
      'two',
    ]);
    expect((await chat.getMessages(12, conv, { limit: 10 })).messages).toHaveLength(2);
    await expect(chat.deleteForMe(99, b.message.id)).rejects.toMatchObject({ statusCode: 404 });

    const list = await chat.listConversations(12, 1, 20);
    expect(list.conversations[0]).toMatchObject({
      otherUser: { id: 25 },
      unreadCount: 0,
      canMessage: true,
    });
  });

  it('deleteConversation clears the thread for me only and it reappears on new messages', async () => {
    const { chat } = setup();
    const conv = (await chat.openDirect(12, 25)).id;
    await chat.sendMessage(12, { conversationId: conv, text: 'hi' });
    await chat.sendMessage(25, { conversationId: conv, text: 'hey' });

    const result = await chat.deleteConversation(12, conv);
    expect(result).toMatchObject({ conversationId: conv, deleted: true });

    // Cleared for me: no inbox row, no history, no unread.
    expect((await chat.listConversations(12, 1, 20)).conversations).toHaveLength(0);
    expect((await chat.getMessages(12, conv, { limit: 10 })).messages).toHaveLength(0);
    expect((await chat.unreadTotal(12)).unreadTotal).toBe(0);

    // The other participant keeps everything.
    expect((await chat.listConversations(25, 1, 20)).conversations).toHaveLength(1);
    expect((await chat.getMessages(25, conv, { limit: 10 })).messages).toHaveLength(2);

    // A new message brings the conversation back with only the new content.
    await chat.sendMessage(25, { conversationId: conv, text: 'back?' });
    expect((await chat.listConversations(12, 1, 20)).conversations).toHaveLength(1);
    expect((await chat.getMessages(12, conv, { limit: 10 })).messages.map((m) => m.body)).toEqual([
      'back?',
    ]);

    await expect(chat.deleteConversation(99, conv)).rejects.toMatchObject({ statusCode: 404 });
  });
});
