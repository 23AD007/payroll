import { useEffect, useState } from 'react';
import { api } from '../lib/api';

type Payment = {
  id: string;
  employeeName: string;
  paidOn: string;
  amount: string;
  method: string;
  reference: string | null;
  reversedAt: string | null;
};

type Props = {
  employees: { id: string; employeeCode: string; name: string }[];
  onChange: () => Promise<void>;
};

export function PaymentsPage({ employees, onChange }: Props) {
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());

  async function load() {
    try {
      setPayments((await api.get<Payment[]>('/api/payments')).data);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not load payments.');
    }
  }

  useEffect(() => { void load(); }, []);

  async function update(action: () => Promise<void>) {
    setError('');
    setBusy(true);
    try {
      await action();
      await Promise.all([load(), onChange()]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Payment operation failed.');
    } finally {
      setBusy(false);
    }
  }

  return <section>
    <h1>Payments</h1>
    {error && <p role="alert">{error}</p>}
    <form className="panel form-panel" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const values = Object.fromEntries(new FormData(form));
      if (!window.confirm('Record this payment?')) return;
      void update(async () => {
        await api.post('/api/payments', { ...values, requestId });
        setRequestId(crypto.randomUUID());
        form.reset();
      });
    }}>
      <label>Employee<select name="employeeId" required><option value="">Choose an employee</option>
        {employees.map(employee => <option key={employee.id} value={employee.id}>{employee.employeeCode} · {employee.name}</option>)}
      </select></label>
      <label>Period start<input name="from" type="date" required /></label>
      <label>Period end<input name="to" type="date" required /></label>
      <label>Payment date<input name="paidOn" type="date" required /></label>
      <label>Amount<input name="amount" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" required /></label>
      <label>Method<select name="method">{['Cash','Bank transfer','Cheque','Other'].map(method => <option key={method}>{method}</option>)}</select></label>
      <label>Reference<input name="reference" maxLength={100} /></label>
      <label>Notes<textarea name="notes" maxLength={500} /></label>
      <button className="btn primary" disabled={busy}>Record payment</button>
    </form>
    <div className="panel">
      <h2>Recent payments</h2>
      {!payments && !error && <p role="status">Loading payments…</p>}
      {payments?.length === 0 && <p>No payments recorded.</p>}
      {payments?.map(payment => <div className="record-row" key={payment.id}>
        <span className="record-main"><b>{payment.employeeName} · ₹{payment.amount}</b>
          <small>{payment.paidOn} · {payment.method}{payment.reference ? ' · ' + payment.reference : ''}</small></span>
        {payment.reversedAt ? <span>Reversed</span> : <button className="btn secondary" type="button" disabled={busy} onClick={() => {
          const reason = window.prompt('Why are you reversing this payment?')?.trim();
          if (reason) void update(async () => { await api.post('/api/payments/' + payment.id + '/reverse', { reason }); });
        }}>Reverse</button>}
      </div>)}
    </div>
  </section>;
}
