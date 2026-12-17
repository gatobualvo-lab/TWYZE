import React from 'react';
import LegalPageLayout from './LegalPageLayout';

const RefundPolicy: React.FC = () => (
  <LegalPageLayout title="Refund Policy" lastUpdated="December 18, 2026">
    <p>
      <strong>Not currently in effect.</strong> TrackWyze is currently free to use — we are not collecting
      subscription payments or any other charges during this testing/early-access phase, so there is nothing to
      cancel or refund because nothing is being charged. This policy describes how refunds will work once we
      introduce paid subscriptions; we'll notify existing users in advance before any billing starts, and this
      notice will be removed once it does.
    </p>
    <p>
      Once billing begins, this policy will cover subscription payments made to TrackWyze via M-Pesa or card
      (processed by Flutterwave) or by manual payment submission.
    </p>

    <h2>1. Free trial</h2>
    <p>
      New accounts start on a free trial. You're never charged during the trial — cancel or simply stop using the
      account and nothing is billed.
    </p>

    <h2>2. Subscription charges</h2>
    <p>
      Paid plans are billed monthly, in advance, in Kenyan Shillings (KES). Your subscription renews automatically
      unless you cancel before the renewal date.
    </p>

    <h2>3. Cancellations</h2>
    <p>
      You can cancel anytime from Account Settings or by contacting <a href="mailto:support@trackwyze.com">support@trackwyze.com</a>.
      Cancelling stops future billing — you keep full access until the end of the period you already paid for (we'll
      email you a reminder 3 days before it ends), then your account moves to the Free plan. We never delete your
      data for non-payment.
    </p>

    <h2>4. Refunds</h2>
    <ul>
      <li><strong>Accidental/duplicate charges:</strong> full refund if you contact us within 7 days of the charge.</li>
      <li><strong>Unused subscription time:</strong> no refund for the unused portion of a billing period if you cancel early — you keep full access until that period ends, as described above.</li>
      <li><strong>Manually-submitted payments awaiting approval:</strong> if a manual payment is rejected by our team (e.g. the proof of payment doesn't match), no charge was ever applied — nothing to refund.</li>
    </ul>
    <p>
      To request a refund, contact <a href="mailto:support@trackwyze.com">support@trackwyze.com</a> with your account
      email and the transaction reference. We aim to respond within 3 business days.
    </p>

    <h2>5. How refunds are issued</h2>
    <p>
      Refunds are returned to the original payment method via Flutterwave (M-Pesa or card) and may take 5–10 business
      days to appear, depending on your provider.
    </p>

    <h2>6. Contact</h2>
    <p>Billing questions: <a href="mailto:support@trackwyze.com">support@trackwyze.com</a>.</p>
  </LegalPageLayout>
);

export default RefundPolicy;
