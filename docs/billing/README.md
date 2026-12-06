# Billing

How billing works, for a firm's owner. The second part is for engineers.

Money and time are worked out by code. No model is asked anything here. Money is kept in whole cents and time in whole minutes.

## Where it lives

- **Billing**, in the sidebar, for an owner. Four tabs: Hours, Invoices, Students, Setup.
- **Hours**, in the same place, for a counselor. Two tabs: My hours, Students. A counselor never sees Invoices or Setup.
- On a phone, both are under "More".
- A **Billing** tab on every student's page, before Profile.
- **Log time** in the Billing header, in the New menu and in the command bar.
- On Today, "3 meetings to confirm as hours" when there are any. It opens Billing.
- The **Signing out** section on the Firm page, under Invitations.

## Hours

### Meetings become hours

When a meeting has ended and was not cancelled, it becomes one entry to confirm: its student, its counselor, the service "Meeting" and its booked length. The counselor is the person who scheduled the meeting. A meeting made before billing was added, or made by the assistant, goes to the firm's earliest owner.

Entries are made when Platinum opens and when Billing opens. Opening it again never makes a second entry for the same meeting. Meetings from more than 14 days before the firm first opened Billing are left out.

Nothing counts against a family until a counselor confirms it.

### Confirming

Each entry under "To confirm" has a length with − and +, then **Confirm** and **Skip**.

- − and + move the length by the firm's rounding step (Setup, "Round time to").
- **Confirm** saves the entry at the length shown.
- **Confirm all 5** confirms every entry in the list at once. An entry whose day has not come (its meeting was moved later) is left waiting; confirmed alone, it is refused as "Log time" refuses such a day.
- **Skip** keeps the entry but never shows or bills it. The meeting is left as it was.

A counselor confirms only their own entries. An owner can confirm anyone's. An owner's Hours tab has **Mine** and **Everyone**.

Logging a meeting through "Log a meeting" also confirms that meeting's entry, at the length on that form. While "Meetings become hours" is off it makes no entry, and the meeting is logged all the same; an entry made before the switch was turned off is still confirmed. A meeting whose day has not come gives no hours, as "Log time" refuses such a day.

### What each row says

Before you confirm, each row says what confirming will do:

| The row says | It means |
| --- | --- |
| 2.5 h left after | The package's hours left once this is confirmed |
| 2.5 h left this month after | The same, for a monthly retainer |
| $138.75 at $185/h | An hourly plan: the amount and the rate. Owners only, or counselors while "Counselors see prices" is on |
| Billed hourly | An hourly plan, for someone who does not see prices |
| Tracked, not billed | A fixed package: the time is kept, nothing is billed for it |
| 0.5 h over the package | It takes the package below zero (in red) |
| No plan yet | The student has no plan, so it bills to nobody |
| Not billed | The service is never billed, such as Admin |

The words show as a warning when a package is at or under the firm's low-hours level.

### Flags

Code adds a sentence under a row when something looks off. Each one is a prompt to check, never a block.

- Notes were logged more than 10 minutes after the booked end: "Booked for 30 min. Notes were logged 45 min after the start."
- The entry overlaps another of the same counselor: "Overlaps another entry of yours that day."
- The entry takes a package below zero: "Past the 10 hours in the package by 30 min."
- The meeting was moved or cancelled after its entry was confirmed: "The meeting was moved after this was confirmed."

### Log time

For time that was not a meeting: essay review, research, a call with a parent.

Choose the student, what it was for, the date and how long: 15, 30, 45, 1 h, 1.5 h, or type the minutes. A note is optional. It is saved confirmed.

If the same student, service and day already has an entry, a warning says so: "You already logged 50 min of essay review for Kevin today. Save this one only if it is a second sitting." It does not stop you.

A note stays inside the firm. A family sees the date, the service and the time, never the note.

Time is never logged, or moved, to a day that has not come.

An invoiced entry says which invoice it is on ("On INV-0012"), or "On a draft". Someone who does not see prices reads only "Invoiced": an invoice's number is not shown to them.

### Suggestions from Google Calendar

A counselor connected to Google gets suggestions from their calendar for the last 14 days. An event that is not a Platinum meeting and whose title has a student's full name or a parent's name becomes an entry to confirm. A parent's name makes it "Family call or email"; a student's makes it "Meeting". It is never added on its own: it waits like any other entry. Turn it off in Setup.

## Plans

The firm keeps the plans it sells (Setup, "Plans you sell"). Each student has at most one active plan, copied from one of those and adjusted for that family. A student with no plan has their time tracked and billed to nobody.

| Kind | What it holds | A confirmed billable hour | What is invoiced |
| --- | --- | --- | --- |
| Hourly | An optional plan rate | Becomes an amount | Confirmed, not yet invoiced hours of the plan through the end of last month |
| Prepaid hours | Hours, a price, an optional rate for extra hours, an optional expiry | Lowers the hours left | The package when the plan starts; extra hours if the firm bills them |
| Fixed package | A price, payment dates and amounts | Is tracked, bills nothing | Each payment when its date is within 14 days |
| Monthly retainer | A monthly price, hours a month | Lowers this month's hours | The fee each month; extra hours if billed |

Hours left is never stored. It is worked out each time: the plan's hours minus the confirmed billable hours in the plan's period. A package's period runs from its start to its expiry. A retainer's is the current month, and unused hours do not carry over.

Hours worked under one plan are never billed by another. When **Change plan** gives a plan another kind, or a new plan replaces an earlier one (**Renew package**, or a plan chosen again), the plan counts hours only from that day, whatever its start date says: the hours before stay with the plan that was in force. A student's first plan counts every hour from its start.

When a package runs out, Setup says what happens: bill extra hours at the hourly rate, or track them and bill nothing until the package is renewed.

When a package is running low, an owner sees **Renew package** on the student's Billing tab.

## Rates

The first rate found applies:

1. The service's rate.
2. The student's plan rate.
3. The counselor's rate.

The rate is frozen on an entry the moment it is confirmed. Changing a rate later changes no entry already confirmed.

## Invoices (owner)

### Ready to invoice

Code works out what is due from confirmed hours and each plan's dates. Each row is one thing due: last month's hours, a package, a payment, a retainer fee, or extra hours.

**Draft invoice** builds the lines and locks those entries to the draft. A locked entry cannot be billed again. A draft goes nowhere until you approve it.

### Drafts

A draft can be edited (its lines and its due date) and deleted. Its total must stay above $0: a draft of $0 is neither saved nor approved ("An invoice needs a total above $0."). Deleting a draft gives its entries back, so they show again in Ready to invoice.

### Approve and send

**Approve and send** goes through Approve like every message: 10 seconds to undo, then by email to the plan's payer from your Gmail, with a private link to the invoice. The payer needs an email address.

The invoice gets the firm's next number when it is first approved: INV-0001, INV-0002 and onward, in order. A number is never used twice, even if its draft is later deleted. Undo within the 10 seconds makes it a draft again, with its number.

A sent invoice is never edited. To change one, void it and draft it again. Once a payment is recorded on it, it can no longer be voided.

An invoice, and a note to the payer, writes no line in Activity: not when it is approved, sent, undone, voided or fails. Every member reads Activity, and a counselor who does not see prices must not learn from it which family was billed.

### Payments and status

**Record payment** takes an amount, a date and how it was paid (Zelle, Check, Card, Cash, Other). It never takes more than is owed.

| Status | When |
| --- | --- |
| Draft | Not approved yet, or its send was undone |
| Sending | Waiting in the outbox |
| Sent | The email went out |
| Part paid | Some of it is paid, also when its send failed |
| Paid | Payments reach the total, also when its send failed |
| Overdue | Past its due date with money still owed |
| Not sent | The send failed and nothing is paid on it. It may still have reached the family, so it never becomes a draft again; it may not have, so it never becomes Overdue. Void it, or record a payment |
| Void | Voided |

### Void

**Void** cancels an invoice that was approved and has no payment recorded on it. Its entries are released and can be invoiced again. Its private link stops working. If its email has not gone yet, it is cancelled. An invoice that is part paid or paid offers no **Void**, and the database refuses it: "An invoice with a payment on it can’t be voided." A reissue would otherwise bill the family again for what they had paid.

### Print

**Print** opens the invoice as paper, ready for the browser's print or save as PDF.

## The parent's page

The invoice email carries a private link. It opens a page with no sign-in. It shows:

- the firm's name and the student's first name (never the last name);
- hours left, and the plan's hours, for a package or a retainer ("this month" for a retainer);
- the recent time, as date, service and length, only while "Parents see the hours behind an invoice" is on;
- the invoice: its lines and total; when part of it is paid, the total, what was paid and what is still due;
- "How to pay", from Setup;
- the counselor's name, for questions.

A family never sees an entry's note, a rate table or anything of another family.

The link works for 90 days from when the email was sent. After that it opens nothing, and the invoice says the family's link is off.

An owner can revoke the link. It then opens nothing. Voiding an invoice revokes its link too. A link of an archived student opens nothing, as a student link does.

## Notes that draft themselves

Two notes to the payer are drafted into the Inbox, waiting for Approve:

- when a package reaches the firm's low-hours level, once per plan period;
- when an invoice passes its due date, once per invoice.

They are fixed wording filled in by code, in the parent's language: English, Simplified or Traditional Chinese. No model writes them. Only an owner can approve them, and nothing goes until someone does.

## Setup (owner)

Every control saves on its own.

- **Plans you sell.** Each plan's name, kind, terms, how many students are on it, and its price. **Add a plan** and **Edit** open a window with that plan's fields.
- **Hourly rates.** By counselor and by service. **Add a service** opens a window with its name and whether it is billed. A service that is never billed says "Never billed".
- **Capturing hours.** "Meetings become hours". "Suggest from Google Calendar". "Round time to": the minute, 5 minutes or 15 minutes. "Warn when a package has": 2 hours left, 3 hours left or 20% left. "When a package runs out": bill extra hours at the hourly rate, or track them and bill nothing until renewed.
- **Invoices.** "Payment is due": on receipt, 14 days or 30 days after the invoice. "How to pay", printed at the foot of every invoice.
- **Who sees what.** "Counselors see prices". "Parents see the hours behind an invoice". "Students see hours left".

A student's plan is chosen on the Students tab or the student's Billing tab, with **Choose a plan**.

## Who sees what

| | Owner | Counselor | Parent | Student |
| --- | --- | --- | --- | --- |
| Log and confirm own hours | Yes | Yes | No | No |
| Everyone's hours | Yes | On a student's Billing tab | No | No |
| Hours left | Yes | Yes | On their page | Only if the firm turns it on |
| Rates, prices, amounts, invoices | Yes | Only if the firm turns it on, read only | Their own invoices | Never |
| Plans, rates, setup | Yes | No | No | No |

The database decides this, not the screen. A counselor who cannot see prices is never sent them.

## Automatic sign-out

Set on the Firm page, under **Signing out**. It applies to everyone in the firm.

- "Sign out after no activity for": 15 minutes, 30 minutes, 1 hour or 4 hours. 30 minutes at first.
- "Always ask for the password after": 12 hours, 24 hours or 7 days, counted from the last sign-in with a password. 12 hours at first.
- "Warn one minute before": on at first.

Activity is a key press, a pointer move, a scroll or a touch, in any Platinum tab. Work in one tab keeps the others signed in.

One minute before, a bar at the top says "Signing you out in 60 seconds", with **Stay signed in**. Any activity puts it away.

At zero, Platinum waits up to 5 seconds for saves already on their way, then signs out on that device. The sign-in appears over the page. The page stays as it was, with whatever was typed. Signing back in as the same person picks up where they left off. All tabs sign out together.

A student's own sign-in signs out after 7 days with no activity. Pages opened from a private link have no sign-in and are not affected.

Sending only runs while someone is signed in. So after an automatic sign-out, automatic reminders wait until the next sign-in.

---

## For engineers

### Tables

All in one migration, `supabase/migrations/20261215000024_billing.sql`. It only adds. It is written and **not pushed**.

| Table | Holds | Read | Write |
| --- | --- | --- | --- |
| `billing_settings` | One row per firm: rounding, low-hours level, what happens at zero, terms, pay text, the three visibility switches, the two capture switches, sign-out limits, the invoice counter | Members (the counter and pay text through functions only) | Owner (never the counter) |
| `billing_services` | Name, billable, order, archived | Members | Owner |
| `time_entries` | Student, counselor, service, date, minutes, note, source, meeting or calendar event, state, billable, flags. Never a rate | Members | Functions only |
| `student_plans` | Student, kind, name, minutes, period start, the day it took its kind (`kind_since`), expiry, payer, active | Members | Owner |
| `student_plan_terms` | A plan's price, rate and payment dates | Owner | Owner |
| `plan_templates` | The plans the firm sells, with prices | Owner | Owner |
| `billing_rates` | Rate by counselor and by service | Owner | Owner |
| `time_entry_amounts` | The rate an entry was confirmed at | Owner | The confirm functions |
| `invoices`, `invoice_lines`, `payments` | Number, student, payer, dates, stored status, lines (at most one per entry), payments | Owner | Functions only |
| `invoice_links` | The SHA-256 of a parent link's secret, revoked, expires (90 days after the send) | The server only | `invoice_link_for_send` (the dispatcher); revoked by `approve_invoice`, `revoke_invoice_link`, `void_invoice` |
| `meeting_counselors` | Who made each meeting (a trigger on `meetings`) | Inside the functions only | The trigger |

Money lives only in owner-read tables, because row level security cannot hide a column. A counselor reads money only through `billing_overview`, and only while "Counselors see prices" is on.

Unique indexes keep anything from being counted or billed twice: one entry per meeting, one per calendar event per counselor, one invoice line per entry, one invoice number per firm, one live invoice per plan and due key.

Deleting a student or a firm deletes its billing rows. An owner's export (`src/lib/exportData.ts`) includes them.

Every table and function is in `docs/access.json`.

### Functions

Each checks the caller's firm and role itself.

- Hours: `sync_meeting_entries`, `confirm_time_entries` (never for a day that has not come), `confirm_meeting_entry`, `skip_time_entry`, `log_time`, `edit_time_entry` (never once invoiced, never to a day that has not come; a counselor only their own).
- Plans: `save_student_plan` (a plan and its terms in one transaction; it sets `kind_since` when a plan replaces another or changes kind).
- Reading: `billing_overview`, everything Billing shows for the person asking.
- Invoices: `draft_invoice`, `save_invoice_draft`, `delete_invoice_draft`, `approve_invoice`, `void_invoice`, `record_payment`, `revoke_invoice_link`.
- The parent's page: `invoice_page`, called only by the server with the hash of the secret. The parent's link: `invoice_link_for_send`, called only by the dispatcher as it sends the invoice's email.

`approve_invoice` queues the email with `queue_message`, so an invoice takes the same path as every message: the 10 second undo, the outbox, the dispatcher, the allowlist. Nothing in billing calls a transport. Saves over a newer row are refused. `log_time` and `record_payment` take an id made in the browser, so a retry saves once.

`POST /api/student` with the action `invoice_page` answers the parent's page (`api/student.ts`; it has no function of its own because a deployment holds at most twelve, see `docs/student-api.md` §4c). It goes through `server/http.ts` with its own rate limits and returns only the contract's `ParentInvoicePage`. No student token or sign-in is read for it. A malformed secret, an unknown, revoked or expired link, a draft or void invoice, and an archived student all get the same 404, and each counts against the address's limit on links that open nothing, as for a student link, but on a count of its own: an invoice link never locks out a student link, or the reverse. The secret is in the link's fragment (`/invoice#<secret>`), never in a path or a log. The browser never makes or sees it: the invoice's email is queued with the placeholder `{{invoice_link}}`, and the dispatcher, as it sends, makes the secret, keeps only its hash through `invoice_link_for_send` (which revokes the invoice's earlier links) and puts the link in the copy handed to the transport. The outbox row keeps the placeholder, so no row, export or backup holds a working link.

### The sums

The sums live once, in Part 2 of `shared/billing.ts`: `rateFor`, `amount`, `usedOn`, `minutesLeft`, `effect`, `flagsFor`, `dueFor` and the invoice status. Pure functions, used by the browser, the preview backend and the tests. Part 1 of the same file is the contract.

The database functions give the same answers. `scripts/test-billing.ts` (part of `npm run test:notes`) checks them against a table of cases.

### The browser

- `src/services/billing.ts`: the billing store, a Zustand store of its own, and one call per write.
- `src/services/billingBackend.ts`: the swappable backend, with the database one.
- `src/screens/counselor/Billing.tsx` and `src/screens/counselor/billing/`: one file per tab, plus Log time and the plan windows.
- `src/screens/counselor/student/BillingTab.tsx`: a student's Billing tab.

### The preview

`preview.billing.ts` is an in-memory billing backend, seeded with an invented firm dated from today.

- `preview.html?path=%2Fapp%2Fbilling` as an owner.
- `&account=counselor` as a counselor.
- `&prices=1` with "Counselors see prices" on.
- `&empty=1` for a new firm.

### Before it goes live

- Push the migration, then regenerate `src/lib/database.types.ts`.
- Set Supabase Auth's inactivity timeout and time-box to the largest values the firm setting allows, as the server's backstop (`docs/DEPLOY.md`).
