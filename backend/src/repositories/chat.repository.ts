import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { ChatChannel } from '../types/chat.js';
import type { Queryable } from '../types/dependencies.js';
import type { RequestStatus } from '../types/request.js';

/** Who may write about an order now. Somebody whose reservation ended or who dropped out is not in it. */
export interface ChatPeople {
  requestId: number;
  requestPublicId: string;
  status: RequestStatus;
  customer: { id: number; name: string };
  pharmacy: { id: number; name: string } | null;
  rider: { id: number; name: string } | null;
}

export async function findChatPeople(db: Queryable, requestPublicId: string): Promise<ChatPeople | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT r.id, r.public_id, r.status, r.customer_id, r.contact_name, p.owner_user_id, p.name AS pharmacy_name, d.user_id AS rider_user_id, u.full_name AS rider_name
       FROM medicine_requests r
       LEFT JOIN pharmacy_request_reservations h ON h.live_request_id = r.id AND h.closed_at IS NULL AND (h.status = 'converted' OR h.expires_at > NOW(3))
       LEFT JOIN pharmacies p ON p.id = h.pharmacy_id
       LEFT JOIN rider_assignments a ON a.live_request_id = r.id AND a.status = 'accepted'
       LEFT JOIN riders d ON d.id = a.rider_id LEFT JOIN users u ON u.id = d.user_id WHERE r.public_id = ?`,
    [requestPublicId],
  );
  const row = rows[0];
  if (!row) return undefined;
  return {
    requestId: row.id,
    requestPublicId: row.public_id,
    status: row.status,
    customer: { id: row.customer_id, name: row.contact_name },
    pharmacy: row.owner_user_id === null ? null : { id: row.owner_user_id, name: row.pharmacy_name },
    rider: row.rider_user_id === null ? null : { id: row.rider_user_id, name: row.rider_name },
  };
}

export interface ChatMessage {
  id: number;
  publicId: string;
  requestId: number;
  channel: ChatChannel;
  senderId: number;
  recipientId: number;
  body: string | null;
  fileId: string | null;
  fileType: string | null;
  readAt: Date | null;
  createdAt: Date;
}

const SELECT = 'SELECT m.*, f.public_id AS file_public_id, f.mime_type FROM chat_messages m LEFT JOIN files f ON f.id = m.file_id';
const toMessage = (row: RowDataPacket): ChatMessage => ({
  id: row.id,
  publicId: row.public_id,
  requestId: row.request_id,
  channel: row.channel,
  senderId: row.sender_id,
  recipientId: row.recipient_id,
  body: row.body,
  fileId: row.file_public_id,
  fileType: row.mime_type,
  readAt: row.read_at,
  createdAt: row.created_at,
});

export async function findChatMessage(db: Queryable, id: number): Promise<ChatMessage> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE m.id = ?`, [id]);
  return toMessage(rows[0]!);
}

export async function findSentMessage(db: Queryable, requestId: number, senderId: number, clientMessageId: string): Promise<ChatMessage | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE m.request_id = ? AND m.sender_id = ? AND m.client_message_id = ?`, [requestId, senderId, clientMessageId]);
  return rows[0] ? toMessage(rows[0]) : undefined;
}

interface Pair {
  requestId: number;
  channel: ChatChannel;
  userId: number;
  partnerId: number;
}

/** Only what these two people wrote to each other, newest first. A new pharmacy or rider never sees the messages of the one before. */
export async function listMessages(db: Queryable, pair: Pair, page: { before?: string | undefined; limit: number }): Promise<ChatMessage[]> {
  const { requestId, channel, userId, partnerId } = pair;
  const [rows] = await db.query<RowDataPacket[]>(
    `${SELECT} WHERE m.request_id = ? AND m.channel = ? AND ((m.sender_id = ? AND m.recipient_id = ?) OR (m.sender_id = ? AND m.recipient_id = ?))
      ${page.before ? 'AND m.id < (SELECT x.id FROM chat_messages x WHERE x.public_id = ? AND x.request_id = m.request_id)' : ''} ORDER BY m.id DESC LIMIT ?`,
    [requestId, channel, userId, partnerId, partnerId, userId, ...(page.before ? [page.before] : []), page.limit],
  );
  return rows.map(toMessage);
}

export async function insertMessage(
  db: Queryable,
  message: Pair & { publicId: string; clientMessageId: string; body: string | null; fileId: number | null },
): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(
    'INSERT INTO chat_messages (public_id, request_id, channel, sender_id, recipient_id, client_message_id, body, file_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [message.publicId, message.requestId, message.channel, message.userId, message.partnerId, message.clientMessageId, message.body, message.fileId],
  );
  return result.insertId;
}

export async function countUnread(db: Queryable, { requestId, channel, userId, partnerId }: Pair): Promise<number> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT COUNT(*) AS n FROM chat_messages WHERE recipient_id = ? AND read_at IS NULL AND request_id = ? AND channel = ? AND sender_id = ?',
    [userId, requestId, channel, partnerId],
  );
  return rows[0]!.n as number;
}

export async function markMessagesRead(db: Queryable, { requestId, channel, userId, partnerId }: Pair): Promise<boolean> {
  const [result] = await db.execute<ResultSetHeader>(
    'UPDATE chat_messages SET read_at = NOW(3) WHERE recipient_id = ? AND read_at IS NULL AND request_id = ? AND channel = ? AND sender_id = ?',
    [userId, requestId, channel, partnerId],
  );
  return result.affectedRows > 0;
}

/** The order and the two people of the message that a photo was sent with. */
export async function findMessageOfFile(db: Queryable, fileId: number): Promise<{ requestPublicId: string; message: ChatMessage } | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT m.*, f.public_id AS file_public_id, f.mime_type, r.public_id AS request_public_id
       FROM chat_messages m JOIN files f ON f.id = m.file_id JOIN medicine_requests r ON r.id = m.request_id WHERE m.file_id = ? LIMIT 1`,
    [fileId],
  );
  return rows[0] && { requestPublicId: rows[0].request_public_id, message: toMessage(rows[0]) };
}
