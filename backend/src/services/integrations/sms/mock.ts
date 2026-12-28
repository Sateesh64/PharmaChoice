import { logger } from '../../../config/logger.js';
import type { SmsMessage, SmsProvider } from './interface.js';

function textOf(message: SmsMessage): string {
  switch (message.template) {
    case 'one_time_code':
      return `your PharmaChoice code is ${message.values.code}`;
    case 'contact_changed':
      return `the ${message.values.what} of your PharmaChoice account was changed. If this was not you, contact support`;
    case 'quotation_ready':
      return `the quotation for ${message.values.requestNumber} is ready. Please answer within ${message.values.minutes} minutes`;
    case 'payment_received':
      return `we received your payment for ${message.values.requestNumber}. The pharmacy is preparing your order`;
    case 'order_paid':
      return `${message.values.requestNumber} is paid. Please prepare the medicines`;
    case 'rider_assigned':
      return `a rider will collect ${message.values.requestNumber} from the pharmacy`;
    case 'delivery_code':
      return `your delivery code for ${message.values.requestNumber} is ${message.values.code}. Tell it to the rider only when you have your order`;
    case 'order_delivered':
      return `${message.values.requestNumber} was delivered`;
    case 'delivery_failed':
      return `${message.values.requestNumber} could not be delivered. The rider brings it back to the pharmacy`;
    case 'account_status':
      return `your PharmaChoice account is now: ${message.values.status}`;
    case 'rider_status':
      return `your rider registration on PharmaChoice is now: ${message.values.status}`;
    case 'pharmacy_status':
      return `your pharmacy registration on PharmaChoice is now: ${message.values.status}`;
  }
}

/** SIMULATED. Sends nothing and writes the message in the API log, so you can read the code during development. */
export const mockSms: SmsProvider = {
  isTest: true,
  async send(message) {
    logger.warn(`TEST MODE, no text message was sent. To ${message.to}: ${textOf(message)}`);
  },
};
