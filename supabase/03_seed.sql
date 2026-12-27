-- SalonLedger: Default Expense Categories & Sample Seed Data (INR)

INSERT INTO public.expense_categories (name, is_default, pnl_group, is_operating_expense) VALUES
  ('Rent', TRUE, 'Rent', TRUE),
  ('Electricity', TRUE, 'Electricity', TRUE),
  ('Water', TRUE, 'Water', TRUE),
  ('Internet', TRUE, 'Other Expenses', TRUE),
  ('Staff Salary', TRUE, 'Staff Salaries', TRUE),
  ('Staff Advances', TRUE, 'Staff Advances', FALSE),
  ('Products', TRUE, 'Products', TRUE),
  ('Maintenance', TRUE, 'Maintenance', TRUE),
  ('Housekeeping', TRUE, 'Other Expenses', TRUE),
  ('Marketing', TRUE, 'Marketing', TRUE),
  ('Miscellaneous', TRUE, 'Other Expenses', TRUE),
  ('Owner Withdrawals', TRUE, 'Owner Withdrawals', FALSE)
ON CONFLICT (name) DO NOTHING;

-- Sample Branches
INSERT INTO public.branches (id, name, code, city, address, phone, is_active) VALUES
  ('11111111-1111-4111-8111-111111111101', 'Indiranagar Flagship', 'BLR-IND', 'Bengaluru', '12th Main Road, Indiranagar', '+91 80 4123 8901', TRUE),
  ('11111111-1111-4111-8111-111111111102', 'Koramangala Studio', 'BLR-KOR', 'Bengaluru', '80 Feet Road, 4th Block, Koramangala', '+91 80 4123 8902', TRUE)
ON CONFLICT (code) DO NOTHING;
