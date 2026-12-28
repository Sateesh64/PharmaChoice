import type { Request } from 'express';
import type { Client } from '../types/auth.js';

export const clientOf = (req: Request): Client => ({ ip: req.ip ?? 'unknown', userAgent: req.get('user-agent') ?? '' });
