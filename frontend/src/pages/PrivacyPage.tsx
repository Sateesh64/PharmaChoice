import { Notice } from '../components/common/Notice';
import { PRIVACY_VERSION } from '../utils/validation';

export function PrivacyPage() {
  return (
    <>
      <h1 className="page-title">Privacy notice</h1>
      <Notice tone="wait">Draft for a demonstration project. A lawyer must review it before real customers use this website.</Notice>
      <div className="flex flex-col gap-3 leading-relaxed">
        <p>We keep your name, mobile number and email to run your account, and the times and devices you sign in from to protect it.</p>
        <p>When you order, we also keep your address, the medicines you ask for and your prescription. Only the pharmacy handling your order can open the prescription. An administrator can open it to check a problem, and every opening is recorded.</p>
        <p>A rider sees your name, address and a way to contact you during a delivery. A rider never sees which medicines you ordered.</p>
        <p>Bills and orders are kept for as long as the law requires.</p>
      </div>
      <p className="text-sm text-muted">Version {PRIVACY_VERSION}</p>
    </>
  );
}
