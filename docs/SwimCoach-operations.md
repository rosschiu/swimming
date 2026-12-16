# SwimCoach operations review

## Mobile walkthrough

Open the local preview at http://localhost:18575 and choose a synthetic account. The attached recording uses a 390 × 844 Chromium viewport. The original school fixture includes eight-lesson packages. New offers default to ten and existing purchases retain their agreed credit count.

1. As Student, open Home to compare unused lessons with credits available for new bookings. Open Classes, choose Next 30 days, and reserve a matching class. Review and confirm. A reservation holds one credit.
2. As Coach, open Classes → Week and select a session. Expand Attendance matrix, then tap a cell for the lesson details. The roster shows the package balance and remaining transfers.
3. As Guardian, select a child → Lessons and booking. Choose a booking to request a change or open the booking form and select Show 30 days. Renew under Packages. For multiple children, check the selected child before purchasing.
4. As Administrator, open Packages → Awaiting expiry to set any required expiry. Under Awaiting payment, verify the student, package, price and external payment before confirming. The system records an offline payment and issues the receipt. It does not collect funds.
5. Under lesson timing, set the change deadline, makeup allowance and approval authority. The defaults are 24 hours, two approved transfers per package, and approval by the original coach or an administrator. Changes apply to existing packages too. A pending request keeps the original seat. Approval rechecks eligibility and capacity.
6. Open the administrator schedule to see occupancy for the filtered dates. Under Manage pool closures select a pool, date range and reason. Review the affected classes before accepting. Repeat for each affected pool. If a lesson has started or a credit needs a replacement expiry, handle that lesson individually first. Reopening a pool does not recreate cancelled reservations.
7. Use New announcement on the administrator home page for school-wide or role-specific notices. For an activity where classes continue, publish an announcement without closing the pool. Notices appear on the next home page load. Renewal and transfer reminders are in-app.

## Process map

```mermaid
flowchart TD
  A[Sign in] --> B{Role}
  B -->|Student or guardian| C[Review balance and upcoming reservations]
  C --> D{Action}
  D -->|Book| E[Check level, capacity, overlap and credit validity]
  E -->|Eligible| F[Reserve seat and one credit]
  E -->|Unavailable| C
  D -->|Change| G[Check cutoff and makeup balance]
  G --> H[Select replacement and request approval]
  H --> I{Approved and still eligible?}
  I -->|Yes| J[Move reservation and notify guardians and coaches]
  I -->|No| K[Keep original booking]
  B -->|Coach| L[Weekly timetable and roster]
  F --> L
  J --> L
  L --> M[Record attendance and apply package policy]
  M --> N{One unused lesson left?}
  N -->|Yes| O[Notify guardian once]
  O --> P[Guardian orders renewal and pays school]
  P --> Q[Administrator confirms payment]
  Q --> R[Issue package credits and receipt]
  B -->|Administrator| S[Review sessions and closures]
  S --> T[Confirm affected classes]
  T --> U[Cancel, return credits, notify and block dates together]
  B -->|Administrator| V[Publish school or role announcement]
```

## Release and recovery

The review build is local. Production has not been migrated. Before releasing, check existing pending mock attempts and resolve them in the simulation environment. Review active package prices and credit counts. Leave ALLOW_MOCK_PAYMENTS and VITE_MOCK_PAYMENTS unset in live deployments. The public demo account shortcuts must only have synthetic records.

Follow [VM delivery](VM-DELIVERY.md) and preserve the current release identifier. Pause writes and worker activity, take a PostgreSQL custom-format dump and a matching media snapshot, then restore to an isolated database and verify counts, receipts and credit totals. Apply migrations 35 and 36 once the backup is verified. Install the matching web and API release together. Check readiness, login, schedule, tuition and scoped notifications before reopening writes.

If verification fails, keep writes paused. Restore the prior release with a compatible database. If the prior API cannot read the new schema, restore the verified backup into a separate database and switch to it with its matching media snapshot. Never discard transactions accepted after a backup. Reconcile them before switching back. Check readiness and all roles again.
