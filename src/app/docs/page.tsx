export default function DocsPage() {
  return (
    <main className="min-h-screen p-6">
      <div className="card space-y-3">
        <h1 className="text-xl font-bold">מסמכי מערכת</h1>
        <ul className="list-disc pr-6 space-y-1">
          <li>
            אפיון מלא (PRD + SRS): <code>docs/PRD_SRS.md</code>
          </li>
          <li>
            Runbook הפעלה ודיפלוי: <code>docs/RUNBOOK.md</code>
          </li>
          <li>
            Use Case Coverage Matrix: <code>docs/USE_CASE_COVERAGE.md</code>
          </li>
          <li>
            דוח LOC: <code>docs/LOC_REPORT.md</code>
          </li>
        </ul>
      </div>
    </main>
  );
}
