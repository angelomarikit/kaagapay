-- 029: KAAGAPAY chart of accounts (from the cooperative's financial statements and notes),
-- account metadata that drives statements/notes/cash flow, event-to-account map, subledger tags.
-- Safe to re-run. See docs/FINANCIAL_EXPERT.md.

-- ---------------------------------------------------------------------------
-- 1. Account metadata
-- ---------------------------------------------------------------------------
alter table public.chart_of_accounts add column if not exists normal_balance text;
alter table public.chart_of_accounts add column if not exists statement text;          -- 'SFC' or 'SO'
alter table public.chart_of_accounts add column if not exists fs_line text;
alter table public.chart_of_accounts add column if not exists note_key text;
alter table public.chart_of_accounts add column if not exists segment text;
alter table public.chart_of_accounts add column if not exists segment_role text;       -- revenue | cost | opex
alter table public.chart_of_accounts add column if not exists cashflow_class text;
alter table public.chart_of_accounts add column if not exists is_contra boolean not null default false;
alter table public.chart_of_accounts add column if not exists is_system boolean not null default false;

-- Re-code legacy seed accounts in place (ids and posted journals stay intact)
update public.chart_of_accounts set code = '3010'
  where code = '2010' and not exists (select 1 from public.chart_of_accounts c2 where c2.code = '3010');
update public.chart_of_accounts set code = '4210'
  where code = '4010' and not exists (select 1 from public.chart_of_accounts c2 where c2.code = '4210');

-- ---------------------------------------------------------------------------
-- 2. Chart of accounts seed
-- columns: code, name, account_type, normal_balance, statement, fs_line, note_key,
--          segment, segment_role, cashflow_class, is_contra
-- ---------------------------------------------------------------------------
insert into public.chart_of_accounts
  (code, name, account_type, normal_balance, statement, fs_line, note_key, segment, segment_role, cashflow_class, is_contra, is_system, is_active)
values
  -- Cash and cash equivalents
  ('1010', 'Cash on Hand', 'asset', 'debit', 'SFC', 'cash', 'cash', null, null, 'cash', false, true, true),
  ('1011', 'Revolving Fund', 'asset', 'debit', 'SFC', 'cash', 'cash', null, null, 'cash', false, false, true),
  ('1020', 'Cash in Bank - Other', 'asset', 'debit', 'SFC', 'cash', 'cash', null, null, 'cash', false, false, true),
  ('1021', 'BPI C/A No. 105230000405 (Butaw)', 'asset', 'debit', 'SFC', 'cash', 'cash', null, null, 'cash', false, true, true),
  ('1022', 'BPI C/A No. 105203000447 (C-Share)', 'asset', 'debit', 'SFC', 'cash', 'cash', null, null, 'cash', false, true, true),
  ('1023', 'BPI C/A No. 105230000597 (Sales)', 'asset', 'debit', 'SFC', 'cash', 'cash', null, null, 'cash', false, true, true),
  ('1030', 'Cash in Cooperative Federation', 'asset', 'debit', 'SFC', 'cash', 'cash', null, null, 'cash', false, false, true),
  ('1040', 'Petty Cash Fund', 'asset', 'debit', 'SFC', 'cash', 'cash', null, null, 'cash', false, false, true),
  -- Loans and receivables
  ('1110', 'Accounts Receivable Trade - Current', 'asset', 'debit', 'SFC', 'loans_receivables', 'loans_receivables', null, null, 'op_loans', false, false, true),
  ('1120', 'Loans Receivable - Current', 'asset', 'debit', 'SFC', 'loans_receivables', 'loans_receivables', null, null, 'op_loans', false, true, true),
  ('1121', 'Loans Receivable - Past Due', 'asset', 'debit', 'SFC', 'loans_receivables', 'loans_receivables', null, null, 'op_loans', false, true, true),
  ('1122', 'Loans Receivable - Restructured', 'asset', 'debit', 'SFC', 'loans_receivables', 'loans_receivables', null, null, 'op_loans', false, true, true),
  ('1130', 'Allowance for Probable Losses - Loans', 'asset', 'credit', 'SFC', 'loans_receivables', 'loans_receivables', null, null, 'op_loans', true, true, true),
  ('1140', 'Advances to Officers, Employees and Members', 'asset', 'debit', 'SFC', 'loans_receivables', 'loans_receivables', null, null, 'op_loans', false, false, true),
  -- Inventories
  ('1210', 'Merchandise Inventory', 'asset', 'debit', 'SFC', 'inventories', 'inventories', null, null, 'op_inventory', false, true, true),
  -- Other current assets
  ('1310', 'Prepaid Expense', 'asset', 'debit', 'SFC', 'other_current_assets', 'other_current_assets', null, null, 'op_other_current_assets', false, false, true),
  ('1390', 'Other Current Assets', 'asset', 'debit', 'SFC', 'other_current_assets', 'other_current_assets', null, null, 'op_other_current_assets', false, false, true),
  -- Other financial assets
  ('1410', 'Time Deposits', 'asset', 'debit', 'SFC', 'other_financial_assets', 'other_financial_assets', null, null, 'inv_financial', false, false, true),
  ('1420', 'Investment in Share Capital (Federation)', 'asset', 'debit', 'SFC', 'other_financial_assets', 'other_financial_assets', null, null, 'inv_financial', false, false, true),
  ('1490', 'Other Financial Assets', 'asset', 'debit', 'SFC', 'other_financial_assets', 'other_financial_assets', null, null, 'inv_financial', false, false, true),
  -- Property, plant and equipment
  ('1510', 'Building and Improvements', 'asset', 'debit', 'SFC', 'ppe', 'ppe', null, null, 'inv_ppe', false, true, true),
  ('1511', 'Accumulated Depreciation - Building and Improvements', 'asset', 'credit', 'SFC', 'ppe', 'ppe', null, null, 'inv_ppe', true, true, true),
  ('1520', 'Building on Leased/Usufruct Land', 'asset', 'debit', 'SFC', 'ppe', 'ppe', null, null, 'inv_ppe', false, true, true),
  ('1521', 'Accumulated Depreciation - Building on Leased/Usufruct Land', 'asset', 'credit', 'SFC', 'ppe', 'ppe', null, null, 'inv_ppe', true, true, true),
  ('1530', 'Furniture, Fixtures and Equipment', 'asset', 'debit', 'SFC', 'ppe', 'ppe', null, null, 'inv_ppe', false, true, true),
  ('1531', 'Accumulated Depreciation - Furniture, Fixtures and Equipment', 'asset', 'credit', 'SFC', 'ppe', 'ppe', null, null, 'inv_ppe', true, true, true),
  ('1540', 'Transportation Equipment', 'asset', 'debit', 'SFC', 'ppe', 'ppe', null, null, 'inv_ppe', false, true, true),
  ('1541', 'Accumulated Depreciation - Transportation Equipment', 'asset', 'credit', 'SFC', 'ppe', 'ppe', null, null, 'inv_ppe', true, true, true),
  -- Intangible assets
  ('1610', 'Franchise Cost', 'asset', 'debit', 'SFC', 'intangible', 'intangible', null, null, 'inv_intangible', false, false, true),
  -- Other non-current assets (schedule of other funds and deposits)
  ('1710', 'PAMANA - Paid-up Share Capital', 'asset', 'debit', 'SFC', 'other_noncurrent_assets', 'other_noncurrent_assets', null, null, 'inv_other_noncurrent', false, false, true),
  ('1720', 'PAMANA - Deposit for Share Capital Subscription', 'asset', 'debit', 'SFC', 'other_noncurrent_assets', 'other_noncurrent_assets', null, null, 'inv_other_noncurrent', false, false, true),
  ('1730', 'PAMANA - Savings Deposit', 'asset', 'debit', 'SFC', 'other_noncurrent_assets', 'other_noncurrent_assets', null, null, 'inv_other_noncurrent', false, false, true),
  ('1740', 'BPI-RB S/A No. 100530100000091 (P8)', 'asset', 'debit', 'SFC', 'other_noncurrent_assets', 'other_noncurrent_assets', null, null, 'inv_other_noncurrent', false, false, true),
  ('1750', 'BPI-RB S/A No. 100530100000109', 'asset', 'debit', 'SFC', 'other_noncurrent_assets', 'other_noncurrent_assets', null, null, 'inv_other_noncurrent', false, false, true),
  ('1760', 'BPI-RB S/A No. 100530100000116', 'asset', 'debit', 'SFC', 'other_noncurrent_assets', 'other_noncurrent_assets', null, null, 'inv_other_noncurrent', false, false, true),
  ('1770', 'BPI-RB S/A No. 100530100002840', 'asset', 'debit', 'SFC', 'other_noncurrent_assets', 'other_noncurrent_assets', null, null, 'inv_other_noncurrent', false, false, true),
  -- Liabilities
  ('2110', 'Savings Deposit', 'liability', 'credit', 'SFC', 'deposit_liabilities', 'deposit_liabilities', null, null, 'fin_deposits', false, true, true),
  ('2210', 'Accounts Payable - Trade', 'liability', 'credit', 'SFC', 'trade_payables', 'trade_payables', null, null, 'op_trade_payables', false, true, true),
  ('2310', 'SSS/ECC/PhilHealth/Pag-IBIG Contributions Payable', 'liability', 'credit', 'SFC', 'accrued_expenses', 'accrued_expenses', null, null, 'op_accrued', false, true, true),
  ('2390', 'Other Accrued Expenses', 'liability', 'credit', 'SFC', 'accrued_expenses', 'accrued_expenses', null, null, 'op_accrued', false, false, true),
  ('2410', 'Interest on Share Capital Payable', 'liability', 'credit', 'SFC', 'other_current_liabilities', 'other_current_liabilities', null, null, 'fin_interest_payable', false, true, true),
  ('2420', 'Patronage Refund Payable', 'liability', 'credit', 'SFC', 'other_current_liabilities', 'other_current_liabilities', null, null, 'fin_patronage_payable', false, true, true),
  ('2430', 'Due to Union/Federation (CETF Apex)', 'liability', 'credit', 'SFC', 'other_current_liabilities', 'other_current_liabilities', null, null, 'op_other_current_liab', false, true, true),
  ('2510', 'PAMANA DCF Loans', 'liability', 'credit', 'SFC', 'loans_payable', 'loans_payable', null, null, 'fin_noncurrent_liab', false, false, true),
  ('2520', 'Loans Payable - Current', 'liability', 'credit', 'SFC', 'loans_payable', 'loans_payable', null, null, 'fin_noncurrent_liab', false, false, true),
  ('2530', 'Loans Payable - Non-current', 'liability', 'credit', 'SFC', 'loans_payable', 'loans_payable', null, null, 'fin_noncurrent_liab', false, false, true),
  ('2610', 'Retirement Payable', 'liability', 'credit', 'SFC', 'retirement_payable', 'retirement_payable', null, null, 'fin_noncurrent_liab', false, false, true),
  ('2710', 'Members'' Benefit and Other Funds Payable', 'liability', 'credit', 'SFC', 'other_noncurrent_liabilities', 'other_noncurrent_liabilities', null, null, 'fin_noncurrent_liab', false, false, true),
  -- Equity
  ('3010', 'Paid-up Share Capital - Common', 'equity', 'credit', 'SFC', 'paid_up_share_capital', 'paid_up_share_capital', null, null, 'fin_share_capital', false, true, true),
  ('3020', 'Deposit for Share Capital Subscription', 'equity', 'credit', 'SFC', 'subscription_deposit', 'subscription_deposit', null, null, 'fin_subscription', false, true, true),
  ('3110', 'Reserve Fund', 'equity', 'credit', 'SFC', 'statutory_funds', 'statutory_funds', null, null, 'fin_statutory', false, true, true),
  ('3120', 'Cooperative Education and Training Fund', 'equity', 'credit', 'SFC', 'statutory_funds', 'statutory_funds', null, null, 'fin_statutory', false, true, true),
  ('3130', 'Community Development Fund', 'equity', 'credit', 'SFC', 'statutory_funds', 'statutory_funds', null, null, 'fin_statutory', false, true, true),
  ('3140', 'Optional Fund', 'equity', 'credit', 'SFC', 'statutory_funds', 'statutory_funds', null, null, 'fin_statutory', false, true, true),
  ('3900', 'Net Surplus (closing account)', 'equity', 'credit', null, null, null, null, null, null, false, true, true),
  -- Income
  ('4110', 'Interest Income on Loans', 'income', 'credit', 'SO', 'credit_income', 'credit_income', 'credit', 'revenue', null, false, true, true),
  ('4120', 'Service Fees', 'income', 'credit', 'SO', 'credit_income', 'credit_income', 'credit', 'revenue', null, false, true, true),
  ('4210', 'Service Income', 'income', 'credit', 'SO', 'service_income', 'service_income', 'service', 'revenue', null, false, true, true),
  ('4310', 'Gross Sales', 'income', 'credit', 'SO', 'consumer_income', 'consumer_income', 'consumer', 'revenue', null, false, true, true),
  ('4410', 'Interest Income from Investments/Deposits', 'income', 'credit', 'SO', 'other_income', 'other_income', 'other', 'revenue', null, false, false, true),
  ('4420', 'Membership Fees', 'income', 'credit', 'SO', 'other_income', 'other_income', 'other', 'revenue', null, false, true, true),
  ('4490', 'Miscellaneous Income', 'income', 'credit', 'SO', 'other_income', 'other_income', 'other', 'revenue', null, false, false, true),
  ('7010', 'Other Items - Gain (Loss)', 'income', 'credit', 'SO', 'other_items', 'other_items', 'other_items', 'revenue', null, false, false, true),
  -- Cost of service / sales and segment operating expenses
  ('5110', 'Cost of Service - Fuel and Lubricants', 'expense', 'debit', 'SO', 'service_income', 'service_income', 'service', 'cost', null, false, true, true),
  ('5120', 'Cost of Service - Vehicle Repair and Maintenance', 'expense', 'debit', 'SO', 'service_income', 'service_income', 'service', 'cost', null, false, true, true),
  ('5130', 'Service Operating Expenses', 'expense', 'debit', 'SO', 'service_income', 'service_income', 'service', 'opex', null, false, false, true),
  ('5310', 'Cost of Sales', 'expense', 'debit', 'SO', 'consumer_income', 'consumer_income', 'consumer', 'cost', null, false, true, true),
  ('5320', 'Consumer Operating Expenses', 'expense', 'debit', 'SO', 'consumer_income', 'consumer_income', 'consumer', 'opex', null, false, false, true),
  -- Financing cost
  ('6110', 'Interest Expense on Borrowings', 'expense', 'debit', 'SO', 'financing_cost', 'financing_cost', 'financing', null, null, false, false, true),
  ('6120', 'Interest Expense on Deposits', 'expense', 'debit', 'SO', 'financing_cost', 'financing_cost', 'financing', null, null, false, false, true),
  ('6130', 'Other Financing Charges', 'expense', 'debit', 'SO', 'financing_cost', 'financing_cost', 'financing', null, null, false, false, true),
  -- Administrative cost (Note 28)
  ('6201', 'Amortization', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, 'noncash_amort', false, true, true),
  ('6202', 'Cooperative Celebration Expense', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6203', 'Communication', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6204', 'Depreciation', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, 'noncash_dep', false, true, true),
  ('6205', 'Employee''s Benefits', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6206', 'Gas, Oil and Lubricants', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6207', 'General Assembly Expense', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6208', 'General Support Services', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6209', 'Members'' Benefit Expense', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6210', 'Miscellaneous Expense', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, true, true),
  ('6211', 'Office Supplies', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, true, true),
  ('6212', 'Officers'' Honorarium and Allowances', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6213', 'Power, Light and Water', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6214', 'Probable Losses on Loans', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, 'noncash_provision', false, true, true),
  ('6215', 'Professional Fees', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6216', 'Repair and Maintenance', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6217', 'Representation', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6218', 'Rentals', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6219', 'Retirement Benefit Expense', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6220', 'Salaries and Wages', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, true, true),
  ('6221', 'Social and Community Service Expense', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6222', 'SSS/PhilHealth/Pag-ibig Contributions', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, true, true),
  ('6223', 'Taxes and Licenses', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6224', 'Trainings/Seminars', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true),
  ('6225', 'Travel and Transportation', 'expense', 'debit', 'SO', 'admin_cost', 'admin_cost', 'admin', null, null, false, false, true)
on conflict (code) do update set
  name = excluded.name,
  account_type = excluded.account_type,
  normal_balance = excluded.normal_balance,
  statement = excluded.statement,
  fs_line = excluded.fs_line,
  note_key = excluded.note_key,
  segment = excluded.segment,
  segment_role = excluded.segment_role,
  cashflow_class = excluded.cashflow_class,
  is_contra = excluded.is_contra,
  is_system = excluded.is_system;

-- Legacy generic expense account: retire it if nothing was ever posted to it
update public.chart_of_accounts c
set is_active = false, name = 'Operating Expenses (legacy, unused)'
where c.code = '5010'
  and not exists (select 1 from public.journal_lines jl where jl.account_id = c.id);

-- ---------------------------------------------------------------------------
-- 3. Event-to-account map (no hard-coded codes in functions)
-- ---------------------------------------------------------------------------
create table if not exists public.gl_account_map (
  event_key text primary key,
  account_id uuid not null references public.chart_of_accounts (id),
  description text
);

alter table public.gl_account_map enable row level security;
drop policy if exists staff_gl_account_map on public.gl_account_map;
create policy staff_gl_account_map on public.gl_account_map
  for all using (public.is_staff()) with check (public.is_staff());

insert into public.gl_account_map (event_key, account_id, description)
select m.event_key, c.id, m.description
from (values
  ('cash_on_hand', '1010', 'Cash leg for cash payments'),
  ('bank_butaw', '1021', 'Bank leg for non-cash butaw'),
  ('bank_cshare', '1022', 'Bank leg for non-cash share capital and subscription'),
  ('bank_sales', '1023', 'Bank leg for other non-cash receipts'),
  ('pos_service_income', '4210', 'POS fare items'),
  ('pos_sales_income', '4310', 'POS product items'),
  ('cost_of_sales', '5310', 'Inventory issued for sale'),
  ('inventory', '1210', 'Merchandise inventory'),
  ('loans_receivable_current', '1120', 'Loan principal, current'),
  ('loans_receivable_past_due', '1121', 'Loan principal, past due'),
  ('loans_receivable_restructured', '1122', 'Loan principal, restructured'),
  ('loan_interest_income', '4110', 'Interest income on loans'),
  ('loan_service_fee', '4120', 'Loan service fees'),
  ('loan_allowance', '1130', 'Allowance for probable losses'),
  ('loan_provision_expense', '6214', 'Provision expense'),
  ('fuel_expense', '5110', 'Fuel purchases'),
  ('maintenance_expense', '5120', 'Vehicle repair and maintenance'),
  ('misc_expense', '6210', 'Fallback expense (flagged for review)'),
  ('supplies_expense', '6211', 'Supplies issued'),
  ('accounts_payable', '2210', 'Trade payables'),
  ('contributions_payable', '2310', 'SSS/PhilHealth/Pag-IBIG payable'),
  ('salaries_expense', '6220', 'Salaries and wages'),
  ('employer_contrib_expense', '6222', 'Employer statutory share'),
  ('depreciation_expense', '6204', 'Depreciation'),
  ('net_surplus', '3900', 'Closing account'),
  ('reserve_fund', '3110', 'Reserve Fund'),
  ('cetf_local', '3120', 'Cooperative Education and Training Fund (local)'),
  ('cetf_apex', '2430', 'Due to CETF (Apex)'),
  ('community_fund', '3130', 'Community Development Fund'),
  ('optional_fund', '3140', 'Optional Fund'),
  ('interest_share_capital_payable', '2410', 'Interest on share capital payable'),
  ('patronage_refund_payable', '2420', 'Patronage refund payable'),
  ('share_capital', '3010', 'Paid-up share capital'),
  ('subscription_deposit', '3020', 'Deposit for share capital subscription'),
  ('savings_deposit', '2110', 'Savings deposit'),
  ('membership_fee', '4420', 'Membership fees')
) as m(event_key, code, description)
join public.chart_of_accounts c on c.code = m.code
on conflict (event_key) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Contribution categories -> accounts (editable in Settings)
-- ---------------------------------------------------------------------------
insert into public.contribution_categories (code, name, gl_account_id)
select v.code, v.name, c.id
from (values
  ('share_capital', 'Paid-up Share Capital', '3010'),
  ('subscription', 'Deposit for Share Capital Subscription', '3020'),
  ('savings', 'Savings Deposit', '2110'),
  ('butaw', 'Butaw (dues)', '4420'),
  ('membership_fee', 'Membership Fee', '4420')
) as v(code, name, acct)
join public.chart_of_accounts c on c.code = v.acct
on conflict (code) do update set gl_account_id = coalesce(public.contribution_categories.gl_account_id, excluded.gl_account_id);

-- ---------------------------------------------------------------------------
-- 5. Expense category -> account map (categories shown in the expense forms)
-- ---------------------------------------------------------------------------
create table if not exists public.expense_category_map (
  category text primary key,
  label text not null,
  account_id uuid not null references public.chart_of_accounts (id),
  is_active boolean not null default true
);

alter table public.expense_category_map enable row level security;
drop policy if exists staff_expense_category_map on public.expense_category_map;
create policy staff_expense_category_map on public.expense_category_map
  for all using (public.is_staff()) with check (public.is_staff());

insert into public.expense_category_map (category, label, account_id)
select v.category, v.label, c.id
from (values
  ('operating', 'Service operating', '5130'),
  ('maintenance', 'Repair and maintenance', '6216'),
  ('administrative', 'Administrative (general)', '6210'),
  ('utilities', 'Power, light and water', '6213'),
  ('payroll', 'Salaries and wages', '6220'),
  ('other', 'Miscellaneous', '6210'),
  ('celebration', 'Cooperative celebration', '6202'),
  ('communication', 'Communication', '6203'),
  ('employee_benefits', 'Employee''s benefits', '6205'),
  ('gas_oil', 'Gas, oil and lubricants (office)', '6206'),
  ('general_assembly', 'General assembly', '6207'),
  ('general_support', 'General support services', '6208'),
  ('members_benefit', 'Members'' benefit', '6209'),
  ('office_supplies', 'Office supplies', '6211'),
  ('honorarium', 'Officers'' honorarium and allowances', '6212'),
  ('professional_fees', 'Professional fees', '6215'),
  ('representation', 'Representation', '6217'),
  ('rentals', 'Rentals', '6218'),
  ('retirement_benefit', 'Retirement benefit', '6219'),
  ('social_community', 'Social and community service', '6221'),
  ('government_contributions', 'SSS/PhilHealth/Pag-IBIG contributions', '6222'),
  ('taxes_licenses', 'Taxes and licenses', '6223'),
  ('trainings', 'Trainings and seminars', '6224'),
  ('travel', 'Travel and transportation', '6225'),
  ('interest_borrowings', 'Interest on borrowings', '6110'),
  ('interest_deposits', 'Interest on deposits', '6120'),
  ('financing_charges', 'Other financing charges', '6130')
) as v(category, label, acct)
join public.chart_of_accounts c on c.code = v.acct
on conflict (category) do nothing;

-- ---------------------------------------------------------------------------
-- 6. Subledger tags and review flags on the ledger
-- ---------------------------------------------------------------------------
alter table public.journal_lines add column if not exists member_id uuid references public.members (id);
alter table public.journal_lines add column if not exists loan_id uuid references public.loans (id);
create index if not exists journal_lines_member_idx on public.journal_lines (member_id) where member_id is not null;
create index if not exists journal_lines_loan_idx on public.journal_lines (loan_id) where loan_id is not null;
create index if not exists journal_lines_account_idx on public.journal_lines (account_id);
create index if not exists journal_entries_date_idx on public.journal_entries (entry_date);
create index if not exists journal_entries_source_idx on public.journal_entries (source_type, source_id);

alter table public.journal_entries add column if not exists needs_review boolean not null default false;
alter table public.journal_entries add column if not exists review_reason text;

-- Loan classification (current / past_due / restructured) drives which receivable account holds principal
alter table public.loans add column if not exists classification text not null default 'current';

-- Settings defaults (never overwrite what the cooperative already set)
insert into public.system_settings (key, value) values
  ('surplus_distribution', '{"reserve":10,"cetf_local":5,"cetf_apex":5,"optional":7,"community":3}'::jsonb),
  ('loan_provision_rates', '{"current":0,"d1_30":0,"d31_90":0,"d91_180":0,"d181_360":0,"d361_plus":0}'::jsonb),
  ('payroll_statutory', '{"employee_rate_percent":0,"employer_rate_percent":0}'::jsonb),
  ('loan_service_fee', '{"percent":0}'::jsonb)
on conflict (key) do nothing;
