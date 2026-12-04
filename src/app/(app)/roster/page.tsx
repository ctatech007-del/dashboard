import { teamClient } from '@/lib/supabase';
import { dmy, STATUS_LABEL } from '@/lib/format';
import { addStudent, uploadCsv } from '@/app/actions';
import { ActionForm } from '@/components/forms';
import { RosterGrid, type RosterStudent } from '@/components/roster-grid';

export default async function Roster({ searchParams }: { searchParams: Promise<{ edit?: string; q?: string }> }) {
  const { db } = await teamClient();
  const { edit, q } = await searchParams;
  const { data } = await db.from('students')
    .select('id, name, ig_handle, email, intake_month, start_date, contract_end, contract_months, status')
    .order('created_at', { ascending: false });
  const students = (data ?? []) as RosterStudent[];
  // Links from other pages ("Edit", "Add Heartbeat e-mail") open the roster on that student
  const linked = edit ? students.find((s) => s.id === edit) : undefined;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  return (
    <>
      <h1 className="display text-4xl mb-6">Roster</h1>

      <section className="card p-5 mb-6">
        <h2 className="display text-2xl mb-4">Add a student</h2>
        <ActionForm action={addStudent} submit="Add student" resetOnSuccess>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Field label="Name"><input name="name" required className="field" /></Field>
            <Field label="IG Handle"><input name="ig_handle" required className="field" /></Field>
            <Field label="Heartbeat E-mail"><input name="email" type="email" className="field" /></Field>
            <Field label="Intake"><input name="intake_month" type="month" className="field" /></Field>
            <Field label="Join date"><input name="start_date" required defaultValue={dmy(today)} placeholder="DD.MM.YYYY" className="field" /></Field>
            <Field label="Contract ends"><input name="contract_end" placeholder="DD.MM.YYYY" className="field" /></Field>
            <Field label="Contract length"><input name="contract_months" type="number" min={1} max={60} className="field" /></Field>
            <Field label="Status">
              <select name="status" defaultValue="active" className="field">
                {Object.entries(STATUS_LABEL).filter(([k]) => k !== 'paused').map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Field>
          </div>
        </ActionForm>
      </section>

      <section className="card p-5 mb-10">
        <h2 className="display text-2xl">Upload a batch</h2>
        <p className="text-sm text-ink-soft mt-1 mb-4">
          CSV columns: Name, IG Handle, Heartbeat E-mail, Intake, Join date, Contract ends, Contract length, Status.{' '}
          <a href="/roster-sample.csv" download className="underline font-semibold">Download a sample</a>
        </p>
        <ActionForm action={uploadCsv} submit="Upload CSV" className="[&>div]:mt-0 flex flex-wrap items-center gap-3">
          <input type="file" name="file" accept=".csv,text/csv" required className="field !w-auto" />
        </ActionForm>
      </section>

      <RosterGrid students={students} initialQuery={linked ? linked.ig_handle : q ?? ''} initialFilter={linked ? 'all' : 'active'} />
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="block text-ink-soft mb-1">{label}</span>
      {children}
    </label>
  );
}
