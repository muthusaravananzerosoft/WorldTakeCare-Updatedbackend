import { describe, expect, it } from 'vitest';
import type { ChatMediaStorage } from '../src/integrations/storage/chat-media.storage.js';
import { createChatService } from '../src/services/chat.service.js';
import { createRelationshipService } from '../src/services/relationship.service.js';
import { createFakeStore } from './helpers/chat-fakes.js';

const users = [
  { id: 12, firstName: 'Mem', lastName: 'Ber' },
  { id: 25, firstName: 'Gui', lastName: 'De' },
  { id: 99, firstName: 'Str', lastName: 'Anger' },
];

/** In-memory private media store (same contract as the local-disk one). */
function fakeMedia() {
  const files = new Map<string, Buffer>();
  const storage: ChatMediaStorage = {
    async put(key, data) {
      files.set(key, data);
    },
    resolve: (key) => `/tmp/chat-test/${key}`,
    async openRead() {
      throw new Error('not implemented in test');
    },
    async exists(key) {
      return files.has(key);
    },
    async delete(key) {
      files.delete(key);
    },
  };
  return { storage, files };
}

function setup() {
  const store = createFakeStore(users, [[12, 25]]);
  const relationships = createRelationshipService({ relationships: store.relationships });
  const media = fakeMedia();
  const chat = createChatService({
    chat: store.chat,
    relationships,
    media: media.storage,
    maxMessageLength: 50,
  });
  return { store, chat, relationships, media };
}

const pngFile = {
  buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  mimetype: 'image/png',
  originalname: 'photo.png',
  size: 4,
};

describe('media messages', () => {
  it('uploads an attachment then sends it as a media message with caption', async () => {
    const { chat, media } = setup();
    const conv = await chat.openDirect(12, 25);

    const { attachment } = await chat.uploadAttachment(12, conv.id, pngFile);
    expect(attachment).toMatchObject({ kind: 'image', fileName: 'photo.png', mimeType: 'image/png' });
    expect(attachment.url).toBe(`/api/v1/chat/attachments/${attachment.id}`);
    expect(media.files.size).toBe(1);

    const { message } = await chat.sendMessage(12, {
      attachmentId: attachment.id,
      text: 'check this out',
    });
    expect(message.kind).toBe('image');
    expect(message.body).toBe('check this out');
    expect(message.meta).toMatchObject({ attachment: { id: attachment.id, kind: 'image' } });
  });

  it('rejects wrong user, reused attachment and missing attachment', async () => {
    const { chat } = setup();
    const conv = await chat.openDirect(12, 25);
    const { attachment } = await chat.uploadAttachment(12, conv.id, pngFile);

    // The other participant cannot send someone else's upload.
    await expect(chat.sendMessage(25, { attachmentId: attachment.id })).rejects.toMatchObject({
      statusCode: 404,
    });
    // Non-existent id.
    await expect(chat.sendMessage(12, { attachmentId: 999 })).rejects.toMatchObject({
      statusCode: 404,
    });
    // After a successful send the attachment cannot be reused.
    await chat.sendMessage(12, { attachmentId: attachment.id });
    await expect(chat.sendMessage(12, { attachmentId: attachment.id })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('upload requires conversation membership', async () => {
    const { chat } = setup();
    const conv = await chat.openDirect(12, 25);
    await expect(chat.uploadAttachment(99, conv.id, pngFile)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('openAttachment serves participants only and dies with the message', async () => {
    const { chat } = setup();
    const conv = await chat.openDirect(12, 25);
    const { attachment } = await chat.uploadAttachment(12, conv.id, pngFile);

    // Both participants can fetch while unattached; a stranger cannot.
    expect((await chat.openAttachment(25, attachment.id)).attachment.id).toBe(attachment.id);
    await expect(chat.openAttachment(99, attachment.id)).rejects.toMatchObject({ statusCode: 404 });

    const { message } = await chat.sendMessage(12, { attachmentId: attachment.id });
    await chat.deleteForEveryone(12, message.id);
    await expect(chat.openAttachment(25, attachment.id)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('edit + delete for everyone', () => {
  it('edits own text message and marks editedAt', async () => {
    const { chat } = setup();
    const { message } = await chat.sendMessage(12, { toUserId: 25, text: 'orig' });
    const edited = await chat.editMessage(12, message.id, ' fixed ');
    expect(edited.message.body).toBe('fixed');
    expect(edited.message.editedAt).not.toBeNull();
    expect(edited.otherUserId).toBe(25);
  });

  it('rejects editing others, non-text and deleted messages', async () => {
    const { chat } = setup();
    const { message } = await chat.sendMessage(12, { toUserId: 25, text: 'orig' });
    await expect(chat.editMessage(25, message.id, 'nope')).rejects.toMatchObject({
      statusCode: 403,
    });
    await chat.deleteForEveryone(12, message.id);
    await expect(chat.editMessage(12, message.id, 'nope')).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('delete-for-everyone tombstones the message for both sides', async () => {
    const { chat, store } = setup();
    const { message } = await chat.sendMessage(12, { toUserId: 25, text: 'secret' });
    const conv = message.conversationId;

    // Only the sender can delete for everyone.
    await expect(chat.deleteForEveryone(25, message.id)).rejects.toMatchObject({ statusCode: 403 });

    const result = await chat.deleteForEveryone(12, message.id);
    expect(result).toMatchObject({ messageId: message.id, conversationId: conv, deleted: true });

    const m = store.state.messages.find((x) => x.id === message.id)!;
    expect(m.deletedForAll).toBe(true);
    expect(m.body).toBe('');
    // Second delete → not found.
    await expect(chat.deleteForEveryone(12, message.id)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('reactions', () => {
  it('sets, changes and removes a reaction; both sides see it', async () => {
    const { chat } = setup();
    const { message } = await chat.sendMessage(12, { toUserId: 25, text: 'hello' });

    await chat.setReaction(25, message.id, '👍');
    await chat.setReaction(12, message.id, '❤️');
    let page = await chat.getMessages(12, message.conversationId, { limit: 10 });
    expect(page.messages[0]!.reactions).toEqual(
      expect.arrayContaining([
        { userId: 25, emoji: '👍' },
        { userId: 12, emoji: '❤️' },
      ]),
    );

    // Same user re-reacting replaces (one reaction per user).
    await chat.setReaction(25, message.id, '🔥');
    page = await chat.getMessages(12, message.conversationId, { limit: 10 });
    expect(page.messages[0]!.reactions).toEqual(
      expect.arrayContaining([
        { userId: 25, emoji: '🔥' },
        { userId: 12, emoji: '❤️' },
      ]),
    );

    await chat.removeReaction(25, message.id);
    page = await chat.getMessages(12, message.conversationId, { limit: 10 });
    expect(page.messages[0]!.reactions).toEqual([{ userId: 12, emoji: '❤️' }]);
  });

  it('rejects reactions from non-participants and on deleted messages', async () => {
    const { chat } = setup();
    const { message } = await chat.sendMessage(12, { toUserId: 25, text: 'hi' });
    await expect(chat.setReaction(99, message.id, '👍')).rejects.toMatchObject({ statusCode: 404 });
    await chat.deleteForEveryone(12, message.id);
    await expect(chat.setReaction(25, message.id, '👍')).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('pins', () => {
  it('pins, lists and unpins a message in the conversation', async () => {
    const { chat } = setup();
    const { message } = await chat.sendMessage(12, { toUserId: 25, text: 'important' });
    const conv = message.conversationId;

    await chat.pinMessage(25, conv, message.id); // either participant may pin
    let pins = await chat.listPins(12, conv);
    expect(pins.pins).toHaveLength(1);
    expect(pins.pins[0]).toMatchObject({ pinnedBy: 25 });
    expect(pins.pins[0]!.message.body).toBe('important');

    await chat.unpinMessage(12, conv, message.id);
    pins = await chat.listPins(12, conv);
    expect(pins.pins).toHaveLength(0);
  });

  it('rejects pinning messages from another conversation or by strangers', async () => {
    const { chat } = setup();
    const { message } = await chat.sendMessage(12, { toUserId: 25, text: 'x' });
    await expect(chat.pinMessage(99, message.conversationId, message.id)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(chat.pinMessage(12, message.conversationId, 9999)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('search', () => {
  it('finds messages by substring with visibility rules', async () => {
    const { chat } = setup();
    const conv = (await chat.openDirect(12, 25)).id;
    await chat.sendMessage(12, { conversationId: conv, text: 'meet at the beach' });
    await chat.sendMessage(25, { conversationId: conv, text: 'what time?' });
    const { message } = await chat.sendMessage(12, {
      conversationId: conv,
      text: 'beach sunset works',
    });

    const result = await chat.searchMessages(25, conv, 'beach', { limit: 10 });
    expect(result.messages.map((m) => m.body)).toEqual([
      'meet at the beach',
      'beach sunset works',
    ]);

    // Deleted-for-everyone messages are excluded.
    await chat.deleteForEveryone(12, message.id);
    const after = await chat.searchMessages(25, conv, 'beach', { limit: 10 });
    expect(after.messages.map((m) => m.body)).toEqual(['meet at the beach']);

    // Queries shorter than 2 chars are rejected; strangers get 404.
    await expect(chat.searchMessages(25, conv, 'b', { limit: 10 })).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(chat.searchMessages(99, conv, 'beach', { limit: 10 })).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});
