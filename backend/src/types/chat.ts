export const chatChannels = ['customer_pharmacy', 'customer_rider'] as const;
export type ChatChannel = (typeof chatChannels)[number];
