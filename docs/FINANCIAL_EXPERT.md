# KAAGAPAY Financial Expert (reviewer and specification)

Kaagapay Multi-Purpose and Transport Service Cooperative, CDA Registration No. 9520-0400 (as printed, right edge cut off in the photos).
Basis: the cooperative's own Statement of Financial Condition, Statement of Operations, Statement of Cash Flows, Statement of Changes in Equity, and Notes 5-29 as of December 31, 2025.

This document is two things:

1. The specification the system is built from (chart of accounts, posting rules, statement formulas).
2. A reviewer checklist. Run it before any change that touches money, the ledger, members' balances, or a statement.

Nothing in this file is tax or audit advice. Items marked OPEN need the cooperative's external auditor or Board to confirm.

---

## 1. How to use this as a reviewer

When a change touches accounting code, answer every question below. If any answer is "no" or "unknown", the change is not done.

1. Does every money-moving action post a balanced journal entry through the posting engine (`post_ledger_entry`), not a direct insert into a ledger-affecting table?
2. Does the account used come from `gl_account_map`, `contribution_categories.gl_account_id`, or `expense_category_map`, not a hard-coded account code?
3. Is the action idempotent (retry or double-click cannot post twice)?
4. Does it respect period locks (`fiscal_periods`)?
5. Does it tag member-related lines with `member_id` and loan-related lines with `loan_id`?
6. After the change, do all invariants in section 7 still hold?
7. Is anything that needs human judgment routed to the Operations Inbox instead of silently guessed?
8. Are all rates and percentages read from `system_settings`, not typed into code?

---

## 2. What the source documents say

### Statement of Financial Condition
- Assets: Current (cash and cash equivalents; loans and receivables; inventories; other current assets). Non-current (other financial assets; property, plant and equipment; intangible assets; other non-current assets).
- Liabilities: Current (deposit liabilities; accrued expenses; other current liabilities). Non-current (loans payable; retirement payable; other non-current liabilities).
- Equity: paid-up share capital; deposit for share capital subscription; statutory funds.

### Statement of Operations
- Revenue from business operations: gross income from credit operations, service operations, consumer operations, plus other income.
- Less expenses: financing cost, administrative cost.
- Net surplus before other items, other items, net surplus.
- Distributed as follows: Reserve Fund 10%, Education and Training Fund (local) 5%, Due to CETF (Apex) 5%, Optional Fund 7%, Community Development Fund 3%, and the remainder to Interest on Share Capital and Patronage Refund Payable.

### Statement of Cash Flows (indirect method)
Operating: net surplus; add depreciation and amortization; add provision for probable losses on loans; changes in loans and receivables, inventories, other current assets, trade and other payables, accrued expenses, other current liabilities.
Investing: property, plant and equipment; financial assets; intangible assets; other non-current assets.
Financing: deposit liabilities; interest on share capital payable; patronage refund payable; paid-up share capital; deposit for share capital subscription; statutory funds; non-current liabilities.
Then net increase (decrease) in cash, cash January 1, cash December 31.

### Statement of Changes in Equity
- Paid-up share capital: authorized P20,000,000.00 divided into shares of P100.00 par. Balance beginning, changes in capital net, balance end.
- Deposit for share capital subscription: balance beginning, net changes, balance end.
- Statutory funds: Reserve Fund (10% provision, adjustments), Cooperative Education and Training Fund (5% provision, utilization), Community Development Fund (3% provision, utilization), Optional Fund (7% provision, utilization).

### Notes (headings as printed)
Cash and cash equivalents; loans and receivables; inventories; other current assets; other financial assets; property, plant and equipment; intangible assets; other non-current assets (with schedule of other funds and deposits); deposit liabilities; trade and other payables; accrued expenses; other current liabilities; loans payable; retirement payable; other non-current liabilities; paid-up share capital; deposit for share capital subscription; statutory funds; income from credit, service, consumer operations; other income; financing cost; administrative cost; reserves.

### Facts worth wiring
- Bank accounts: BPI C/A No. 105230000405 (Butaw), 105203000447 (C-Share), 105230000597 (Sales). Also Cash on Hand, Revolving Fund, Petty Cash Fund, Cash in Cooperative Federation.
- Other funds and deposits: PAMANA paid-up share capital, PAMANA deposit for share capital subscription, PAMANA savings deposit, BPI-RB savings accounts 100530100000091 (P8), 100530100000109, 100530100000116, 100530100002840 (names cut off).
- Loans payable: PAMANA DCF Loans.
- PPE (visible columns): Building and Improvements cost 368,497 (accumulated depreciation 73,699 at 2024, additions 24,566, 98,266 at 2025). Building on Leased/Usufruct Land cost 154,833 (61,933, additions 15,483, 77,417). The next column (furniture, fixtures, equipment) is cut off.
  - 368,497 / 24,566 = 15.0, so straight-line over 15 years.
  - 154,833 / 15,483 = 10.0, so straight-line over 10 years.
  - 98,266 / 24,566 = 4.0 years elapsed; 77,417 / 15,483 = 5.0 years elapsed.

### Inconsistencies found in the documents (recorded, not guessed)
1. Note numbers printed on the statements (1-7 on operations, 7-23 on financial condition) do not match the note headings (5-29). The system keys notes by account group, not by number.
2. "Trade and other payables" has a note (and a cash flow line) but no line on the printed Statement of Financial Condition. The system adds the line so the statement balances. OPEN: confirm where the auditor presents it.
3. "Loans Payable - Current" appears under both the trade and other payables note and the loans payable note. The system keeps one account under loans payable and flags the duplicate label. OPEN.
4. Note 29 says the reserve is at least 50% for the first five years and 10% thereafter; the statement uses 10%. Decision recorded: fixed 10%, editable in Settings (`surplus_distribution`).
5. The printed pages are cut off at the right edge. No balances are visible except the PPE figures above. Opening balances must be entered from the signed statement.
6. Whether the segment lines on the face of the Statement of Operations are "gross" or net of segment operating expenses is not clear (the notes subtract segment operating expenses; the face says "gross"). Decision: the face uses the note's final figure. This matters only if segment operating expense accounts are used; automation only uses cost of service and cost of sales. OPEN.
7. "Butaw" (dues) treatment: income or fund? The encoder's Daily Collection Report lists Butaw first under "service income" with dispatching, night shift, terminal, registration and management fees. Decision (migration 034): butaw is service income, account 4219 Butaw (Dues) Income, still editable through `contribution_categories.gl_account_id`. OPEN for the auditor, but it now matches how the cooperative's own workbook presents it.
8. Member allocation of Interest on Share Capital and Patronage Refund (basis, rates) is a Board policy not in the documents. The ledger holds the totals; per-member allocation is OPEN.

---

## 3. Chart of accounts (canonical)

Columns in the database: `normal_balance` (debit or credit), `statement` (SFC or SO), `fs_line`, `note_key`, `segment`, `segment_role` (revenue, cost, opex), `cashflow_class`, `is_contra`, `is_system`.

### Assets (1xxx)
| Code | Account | fs_line | cashflow_class |
|---|---|---|---|
| 1010 | Cash on Hand | cash | cash |
| 1011 | Revolving Fund | cash | cash |
| 1020 | Cash in Bank - Other | cash | cash |
| 1021 | BPI C/A 105230000405 (Butaw) | cash | cash |
| 1022 | BPI C/A 105203000447 (C-Share) | cash | cash |
| 1023 | BPI C/A 105230000597 (Sales) | cash | cash |
| 1030 | Cash in Cooperative Federation | cash | cash |
| 1040 | Petty Cash Fund | cash | cash |
| 1110 | Accounts Receivable Trade - Current | loans_receivables | op_loans |
| 1120 | Loans Receivable - Current | loans_receivables | op_loans |
| 1121 | Loans Receivable - Past Due | loans_receivables | op_loans |
| 1122 | Loans Receivable - Restructured | loans_receivables | op_loans |
| 1130 | Allowance for Probable Losses - Loans (contra) | loans_receivables | op_loans |
| 1140 | Advances to Officers, Employees and Members | loans_receivables | op_loans |
| 1210 | Merchandise Inventory | inventories | op_inventory |
| 1310 | Prepaid Expense | other_current_assets | op_other_current_assets |
| 1390 | Other Current Assets | other_current_assets | op_other_current_assets |
| 1410 | Time Deposits | other_financial_assets | inv_financial |
| 1420 | Investment in Share Capital (Federation) | other_financial_assets | inv_financial |
| 1490 | Other Financial Assets | other_financial_assets | inv_financial |
| 1510 / 1511 | Building and Improvements / Accumulated Depreciation | ppe | inv_ppe |
| 1520 / 1521 | Building on Leased/Usufruct Land / Accumulated Depreciation | ppe | inv_ppe |
| 1530 / 1531 | Furniture, Fixtures and Equipment / Accumulated Depreciation | ppe | inv_ppe |
| 1540 / 1541 | Transportation Equipment / Accumulated Depreciation (assumed class) | ppe | inv_ppe |
| 1610 | Franchise Cost | intangible | inv_intangible |
| 1710 | PAMANA Paid-up Share Capital | other_noncurrent_assets | inv_other_noncurrent |
| 1720 | PAMANA Deposit for Share Capital Subscription | other_noncurrent_assets | inv_other_noncurrent |
| 1730 | PAMANA Savings Deposit | other_noncurrent_assets | inv_other_noncurrent |
| 1740 | BPI-RB S/A 100530100000091 (P8) | other_noncurrent_assets | inv_other_noncurrent |
| 1750 | BPI-RB S/A 100530100000109 | other_noncurrent_assets | inv_other_noncurrent |
| 1760 | BPI-RB S/A 100530100000116 | other_noncurrent_assets | inv_other_noncurrent |
| 1770 | BPI-RB S/A 100530100002840 | other_noncurrent_assets | inv_other_noncurrent |

### Liabilities (2xxx)
| Code | Account | fs_line | cashflow_class |
|---|---|---|---|
| 2110 | Savings Deposit | deposit_liabilities | fin_deposits |
| 2210 | Accounts Payable - Trade | trade_payables | op_trade_payables |
| 2310 | SSS/ECC/PhilHealth/Pag-IBIG Contributions Payable | accrued_expenses | op_accrued |
| 2390 | Other Accrued Expenses | accrued_expenses | op_accrued |
| 2410 | Interest on Share Capital Payable | other_current_liabilities | fin_interest_payable |
| 2420 | Patronage Refund Payable | other_current_liabilities | fin_patronage_payable |
| 2430 | Due to Union/Federation (CETF Apex) | other_current_liabilities | op_other_current_liab |
| 2510 | PAMANA DCF Loans | loans_payable | fin_noncurrent_liab |
| 2520 | Loans Payable - Current | loans_payable | fin_noncurrent_liab |
| 2530 | Loans Payable - Non-current | loans_payable | fin_noncurrent_liab |
| 2610 | Retirement Payable | retirement_payable | fin_noncurrent_liab |
| 2710 | Members' Benefit and Other Funds Payable | other_noncurrent_liabilities | fin_noncurrent_liab |

### Equity (3xxx)
| Code | Account | fs_line | cashflow_class |
|---|---|---|---|
| 3010 | Paid-up Share Capital - Common | paid_up_share_capital | fin_share_capital |
| 3020 | Deposit for Share Capital Subscription | subscription_deposit | fin_subscription |
| 3110 | Reserve Fund | statutory_funds | fin_statutory |
| 3120 | Cooperative Education and Training Fund | statutory_funds | fin_statutory |
| 3130 | Community Development Fund | statutory_funds | fin_statutory |
| 3140 | Optional Fund | statutory_funds | fin_statutory |
| 3900 | Net Surplus (closing account) | none | none |

The pre-existing account code `2010 Member Share Capital` (typed as equity) is re-coded in place to 3010. Account ids, and every posted journal that references it, are unchanged. The existing `4010 Transport Income` is re-coded to 4210 the same way.

### Income (4xxx)
| Code | Account | fs_line | segment_role |
|---|---|---|---|
| 4110 | Interest Income on Loans | credit_income | revenue |
| 4120 | Service Fees | credit_income | revenue |
| 4210 | Service Income (transport fares) | service_income | revenue |
| 4310 | Gross Sales | consumer_income | revenue |
| 4410 | Interest Income from Investments/Deposits | other_income | revenue |
| 4420 | Membership Fees | other_income | revenue |
| 4490 | Miscellaneous Income | other_income | revenue |
| 7010 | Other Items - Gain (Loss) | other_items | revenue |

### Cost of service, cost of sales, segment operating expenses (5xxx)
| Code | Account | fs_line | segment_role |
|---|---|---|---|
| 5110 | Cost of Service - Fuel and Lubricants | service_income | cost |
| 5120 | Cost of Service - Vehicle Repair and Maintenance | service_income | cost |
| 5130 | Service Operating Expenses | service_income | opex |
| 5310 | Cost of Sales | consumer_income | cost |
| 5320 | Consumer Operating Expenses | consumer_income | opex |

Decision: fuel and vehicle maintenance are cost of service (they are directly caused by running the service), not administrative gas and repair.

### Financing cost (6100)
6110 Interest Expense on Borrowings; 6120 Interest Expense on Deposits; 6130 Other Financing Charges.

### Administrative cost (6200), from Note 28
6201 Amortization (noncash_amort); 6202 Cooperative Celebration Expense; 6203 Communication; 6204 Depreciation (noncash_dep); 6205 Employee's Benefits; 6206 Gas, Oil and Lubricants; 6207 General Assembly Expense; 6208 General Support Services; 6209 Members' Benefit Expense; 6210 Miscellaneous Expense; 6211 Office Supplies; 6212 Officers' Honorarium and Allowances; 6213 Power, Light and Water; 6214 Probable Losses on Loans (noncash_provision); 6215 Professional Fees; 6216 Repair and Maintenance; 6217 Representation; 6218 Rentals; 6219 Retirement Benefit Expense; 6220 Salaries and Wages; 6221 Social and Community Service Expense; 6222 SSS/PhilHealth/Pag-ibig Contributions; 6223 Taxes and Licenses; 6224 Trainings/Seminars; 6225 Travel and Transportation.

---

## 4. Posting rules (event to journal)

All entries are posted by database functions. The account for each leg comes from `gl_account_map` unless a category table says otherwise. "Cash leg" means: cash on hand when the payment method is cash; otherwise a bank account chosen by purpose (share capital and subscription: C-Share account 1022; butaw: Butaw account 1021; everything else: Sales account 1023).

| Event | Debit | Credit | Tags |
|---|---|---|---|
| POS collection, confirmed (fare items) | Cash leg | 4210 Service Income | none |
| POS collection, confirmed (product items) | Cash leg | 4310 Gross Sales | none |
| POS collection, digital and pending | no entry until verified | | verification posts the same entry |
| Member contribution: share capital | Cash leg | 3010 | member |
| Member contribution: subscription deposit | Cash leg | 3020 | member |
| Member contribution: savings deposit | Cash leg | 2110 | member |
| Member contribution: butaw | Cash leg | 4219 (category-mapped) | member |
| Member contribution: membership fee | Cash leg | 4420 (category-mapped) | member |
| Member withdrawal: savings or capital share | 2110 or 3010 (cannot exceed the member's balance) | Cash leg | member |
| Loan approval deductions (paid-up %, savings %, set in Settings) | part of 1120 principal | 3010 paid-up, 2110 savings, member-tagged, instead of cash | member, loan |
| Encoder: Daily Collection Report line | that fund's cash account | the category's account (see section 11) | none |
| Encoder: Cash Disbursement line | the category's account | that fund's cash account | none |
| Encoder: fund transfer | to-fund cash account | from-fund cash account | none |
| Encoder entry voided | reversing entry (debits and credits swapped), original stays | | source_type `encoder_batch_void` |
| Loan approval and disbursement | 1120 principal | Cash leg (principal less fee), 4120 service fee | member, loan |
| Loan repayment | Cash leg | 1120 (or 1121 if past due) principal, 4110 interest | member, loan |
| Loan reclassification (monthly) | 1121 | 1120 | member, loan |
| Loan provision (monthly) | 6214 | 1130 | none |
| Fuel purchase (cash) | 5110 | Cash leg | none |
| Fuel purchase (on account) | 5110 | 2210 | none |
| Vehicle maintenance (completed) | 5120 | Cash leg or 2210 | none |
| Operating expense | account from `expense_category_map` (else 6210 and flagged) | Cash leg or 2210 | none |
| Payroll approval | 6220 gross, 6222 employer share | Cash leg net pay, 2310 deductions and employer share | none |
| Inventory receive | 1210 | Cash leg or 2210 | none |
| Inventory issue | 5310 sale, 5120 maintenance, or 6211 | 1210 | none |
| AP invoice | expense or 1210 | 2210 | none |
| AP payment | 2210 | Cash leg | none |
| Depreciation (monthly) | 6204 | accumulated depreciation of the asset class | none |
| Manual cash movement (any account) | in: Cash leg; out: account | in: account; out: Cash leg | optional member |
| Opening balances | per line | per line | source_type `opening` |
| Year-end closing | each income account | each expense account, net to 3900 | source_type `closing` |
| Surplus distribution | 3900 | 3110, 3120, 2430, 3140, 3130, then 2410 and 2420 | source_type `distribution` |

Rounding: amounts are numeric(18,2). On distribution, every allocation is rounded to centavos and the last allocation is computed as the remainder so the entry always balances.

---

## 5. Statement formulas

Sign convention: stored balances are debit minus credit. A statement line shows normal-balance sign (assets and expenses debit, liabilities, equity and income credit).

Statement of Financial Condition (as of a date): sum accounts by `fs_line`. Contra accounts net in their line. Equity includes undistributed net surplus: the balance of all income and expense accounts through the date (after year-end closing these are zero and 3900 carries the surplus until distribution) plus 3900.

Statement of Operations (period): for each segment, revenue minus cost minus segment operating expenses. Total revenue = credit + service + consumer + other income. Expenses = financing cost + administrative cost. Net surplus before other items = total revenue minus expenses. Other items from 7010. Entries with source_type `closing` or `distribution` are excluded from period operations.

Distribution section: percentages from `system_settings.surplus_distribution`, amounts = net surplus x percentage (positive surplus only), remainder to interest on share capital and patronage refund.

Statement of Cash Flows (period, indirect): for any class, the line equals the sum of (credit minus debit) over posted entries in the period, excluding `closing` and `distribution` entries.
- Net surplus: income and expense accounts for the period.
- Add depreciation and amortization: expense in classes noncash_dep and noncash_amort.
- Add provision: expense in class noncash_provision.
- Loans and receivables line = sum(credit - debit) on op_loans accounts minus provision. This stays correct when loans are written off against the allowance.
- Property, plant and equipment line = sum(credit - debit) on inv_ppe minus depreciation. Intangible assets line = sum on inv_intangible minus amortization.
- All other lines = sum(credit - debit) of their class.
- Net increase in cash = operating + investing + financing. Check: it must equal the movement of cash accounts.

Statement of Changes in Equity (period): for each equity account, beginning balance, provision (credits from `distribution` entries), other changes or utilization (all other movements), ending balance.

Notes: each note lists its accounts with current and prior year balance and links to journal lines.

---

## 6. Year-end close and distribution

1. Month close locks a period after a trial balance check.
2. Year-end close posts the closing entry (income and expense to 3900), dated December 31.
3. If net surplus is positive, post the distribution from 3900 using the configured percentages. The Board decides the split of the remainder between interest on share capital and patronage refund; the system requires that split as an input and refuses to guess.
4. All twelve periods of the year are locked.
5. Closing the same year twice is rejected.

Defaults in `system_settings.surplus_distribution`: reserve 10, cetf_local 5, cetf_apex 5, optional 7, community 3. Settings are editable by staff; every change is logged in `audit_logs`.

---

## 7. Invariants the system must hold

1. Every posted journal entry balances to the centavo, and is non-zero.
2. Trial balance: total debits equal total credits.
3. Assets equal liabilities plus equity (including undistributed surplus).
4. Control accounts agree with subledgers: loans receivable accounts 1120 + 1121 + 1122 equal the sum of outstanding principal of active loans; savings deposit, share capital and subscription accounts equal the sum of member-tagged lines.
5. Ending cash on the cash flow statement equals the cash accounts on the financial condition statement.
6. Net surplus on the cash flow statement equals net surplus on the statement of operations.
7. No posting into a closed period.
8. Every account with a balance has a `fs_line`; every non-cash balance sheet account has a `cashflow_class`.

The Operations Inbox reports violations of invariants 1, 3, 4, 8 and unresolved review items.

---

## 8. Supervision policy (cooperative-appropriate, minimum oversight)

Automatic, no human action: every posting listed in section 4; monthly depreciation (on demand, idempotent); loan reclassification and provision (on demand, idempotent); statements and notes (always computed from the ledger).

Human action, only these:
1. Loan approval (existing control).
2. Verify a digital payment (GCash, Maya, QR Ph, bank transfer): one click, then the entry posts.
3. Month close: one click after the system shows the trial balance is clean.
4. Year-end close and the Board's split of the remainder.
5. Resolve exceptions in the Operations Inbox (unmapped expense category, unbalanced check, subledger mismatch, provision rates not set).
6. Verify the encoder's entries (one click, or "Verify all"), and confirm any encoder category account marked "to confirm" once.

Everything else is read-only for the person doing day-to-day work.

---

## 9. Open items for the auditor and the Board

- Encoder categories whose account is "to confirm" (section 11). The administrator confirms each once under Operations, Account Map.
- Whether the P5, K-Unit, FEA and Maybank pockets in the cooperative's workbooks are separate bank/cash accounts (modelled that way: 1024-1028) or sub-funds of one account.
- Old versus new loan collections (the workbook splits them) are posted to the same loan accounts; the split is not kept.
- Provision rates by past-due bucket (`loan_provision_rates`). Default is 0 for every bucket and the Inbox warns until they are set. Rates are the Board's and auditor's call.
- Statutory payroll rates (`payroll_statutory`). Default is 0.
- Items marked OPEN in section 2.
- Per-member allocation of interest on share capital and patronage refund.
- Whether transportation equipment belongs in PPE class 1540 or another class (the printed PPE columns are cut off).
- Opening balances as of December 31, 2025 must be entered once from the signed statements (Operations, Opening Balances).

---

## 11. The encoder's daily books (migration 034)

The cooperative's encoder keeps two workbooks: DAILY-COLLECTION-REPORT (what came in, by pocket) and CASH-DISBURSEMENT-EXPENSES (what went out, by pocket). They are now posted through the same engine as everything else.

- **Pockets are cash funds** (`cash_funds`): Butaw 1021, C-Share 1022, Sales 1023, P5 1024, Savings 1025, K-Unit 1026, FEA 1027, Maybank 1028. Every encoder line moves one fund's cash account against one category account.
- **Categories** (`encoder_categories`) are the workbook rows. `entry_mode = 'direct'` rows are lump sums the encoder types (butaw, fees, rentals, sales by product line, salaries, supplies, utilities and so on). `entry_mode = 'module'` rows (savings, capital share, subscription, loan principal and interest collected, loans released, savings and share withdrawals) are never typed as lumps: they are posted member by member, so the member subledger always agrees with the control accounts (invariants 3 and 4). The workbook shows them read-only from the ledger.
- **Entry**: `post_encoder_batch` (kind receipt or disbursement), `post_fund_transfer`, both idempotent on `client_request_id`, period-locked, and refusing future dates, negative amounts, wrong-kind categories and module categories. Batch references: DCR-YYYYMMDD-nn, CDV-YYYYMMDD-nn, FTR-YYYYMMDD-nn.
- **Supervision**: the encoder never needs approval to post. The administrator verifies batches in one click (Operations, Encoder Entries, or the Inbox), which records that a person looked; it does not change the books. Posted entries cannot be edited: a mistake is voided (`void_encoder_batch`), which posts a reversing entry on the original date unless that month is closed. The encoder may void only her own unverified entries.
- **Confirmed flag**: categories whose account is my reading of the workbook (for example "Grant", "Surety bond", "Slot 200K", the FEA pocket as liability 2710) carry `confirmed = false`. The Inbox lists them once there is activity on them; "Confirm all" or per-line confirmation clears them.
- **POS overlap**: if the cooperative's POS already records and posts a day's sales, the encoder must not type the same sales again. The sheet shows the POS total for the day as a warning.
- **Monthly report** (`encoder_monthly_report`): one row per category, one column per month, from the ledger and the encoder lines. Voided entries are excluded.
- **Not verified by a human accountant**: the category-to-account choices, the pocket model, and butaw as service income. Everything else is enforced and tested (supabase/tests).

---

## 10. Reviewer prompt (copy into a review request)

> Review this change against docs/FINANCIAL_EXPERT.md. Check sections 1, 4, 5 and 7. List any posting that bypasses the posting engine, any hard-coded account, any non-idempotent path, any unbalanced or period-unsafe path, any invariant that could break, and any decision that should have been routed to the Operations Inbox. State what was verified against a database and what was only checked in code.
