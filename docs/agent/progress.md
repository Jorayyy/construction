# UI refresh progress

Started: 2026-12-30
Mode: antislop during
Status: complete

## User request
- Convert the desktop navbar into a left sidebar.
- Add pagination to the ledger.
- Modernize buttons, text inputs, selects, and textareas, and fix obvious layout misalignments.
- Keep this file updated after each phase so work can resume if the session runs out of tokens.

## Plan
1. Update shared UI tokens and control styles in `src/app/globals.css`.
2. Replace the desktop top navbar with a fixed left sidebar; keep bottom navigation on mobile; adjust loading shell.
3. Add server-side ledger pagination with accessible previous/next and page links.
4. Fix audited alignment issues: workers PIN help text, attendance review row/reason field, schedule time grid, weekly payroll money inputs and action row, project assignment summary tap target, page/column gap consistency, and two-column breakpoints after sidebar width.
5. Verify with typecheck, lint, tests, and build.

## Checklist
- [x] Shared modern control styles
- [x] Sidebar shell and responsive nav
- [x] Ledger pagination
- [x] Alignment fixes
- [x] Verification

## Files changed
- `src/app/globals.css`
- `src/app/app/layout.tsx`
- `src/components/nav-links.tsx`
- `src/app/loading.tsx`
- `src/app/app/ledger/page.tsx`
- `src/app/app/access/page.tsx`
- `src/app/app/attendance/page.tsx`
- `src/app/app/payroll/weekly/page.tsx`
- `src/app/app/projects/page.tsx`
- `src/app/app/projects/[id]/page.tsx`
- `src/app/app/workers/page.tsx`
- `src/app/app/workers/[id]/page.tsx`
- `src/components/schedule-fields.tsx`

## Verification
- `npm run typecheck`: passed
- `npm run lint`: passed
- `npm test`: 5 files, 40 tests passed
- `npm run build`: passed

## Notes
- Keep existing paper/ink/yellow palette and system font stack.
- Mobile bottom nav remains; desktop sidebar replaces top nav.
- No commit or push unless requested.
