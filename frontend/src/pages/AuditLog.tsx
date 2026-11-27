import { useEffect, useState } from 'react'
import { api } from '../api'

type Row = { id: number; timestamp: string; actor: string; entity: string; entity_id: number; action: string; before: string; after: string; hash: string }

export default function AuditLog() {
  const [rows, setRows] = useState<Row[]>([])
  const [chain, setChain] = useState<string>('')
  const [err, setErr] = useState('')
  useEffect(() => { api<Row[]>('/audit').then(setRows).catch((e) => setErr(String(e))) }, [])
  const verify = async () => {
    const r = await api<{ ok: boolean; first_bad_row: number | null }>('/audit/verify')
    setChain(r.ok ? 'Chain intact' : `Tampering detected at row ${r.first_bad_row}`)
  }
  return (
    <div>
      <div className="mb-4 flex items-center gap-4">
        <h1 className="text-xl font-semibold">Audit log</h1>
        <button onClick={verify} className="rounded bg-indigo-600 px-3 py-1 text-sm text-white">Verify chain</button>
        <span className="text-sm">{chain}</span>
      </div>
      {err && <p className="text-red-600">{err}</p>}
      <table className="w-full text-left text-sm">
        <thead><tr className="border-b"><th>Time</th><th>Actor</th><th>Entity</th><th>Action</th><th>Before</th><th>After</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b align-top">
              <td>{r.timestamp}</td><td>{r.actor}</td><td>{r.entity} #{r.entity_id}</td><td>{r.action}</td>
              <td className="font-mono text-xs">{r.before}</td><td className="font-mono text-xs">{r.after}</td>
            </tr>
          ))}
          {!rows.length && !err && <tr><td colSpan={6} className="py-6 text-slate-500">No decisions recorded yet.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}
