-- SalonLedger: Row Level Security (RLS) Policies for Supabase PostgreSQL

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_tips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incentive_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.package_incentives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.revenue_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Helper functions
CREATE OR REPLACE FUNCTION public.is_owner()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid() AND role = 'OWNER' AND is_active = TRUE
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.has_branch_access(target_branch_id UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid()
      AND is_active = TRUE
      AND (role = 'OWNER' OR target_branch_id = ANY(branch_ids))
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- users
CREATE POLICY users_self_or_owner_read ON public.users
  FOR SELECT USING (id = auth.uid() OR public.is_owner());
CREATE POLICY users_owner_write ON public.users
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- branches
CREATE POLICY branches_select ON public.branches
  FOR SELECT USING (public.has_branch_access(id));
CREATE POLICY branches_owner_write ON public.branches
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- staff
CREATE POLICY staff_select ON public.staff
  FOR SELECT USING (public.has_branch_access(branch_id));
CREATE POLICY staff_owner_write ON public.staff
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- attendance
CREATE POLICY attendance_select ON public.attendance
  FOR SELECT USING (public.has_branch_access(branch_id));
CREATE POLICY attendance_insert ON public.attendance
  FOR INSERT WITH CHECK (public.has_branch_access(branch_id));
CREATE POLICY attendance_update ON public.attendance
  FOR UPDATE USING (public.has_branch_access(branch_id))
  WITH CHECK (public.has_branch_access(branch_id));
CREATE POLICY attendance_owner_delete ON public.attendance
  FOR DELETE USING (public.is_owner());

-- expense_categories
CREATE POLICY expense_categories_read ON public.expense_categories
  FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY expense_categories_owner_write ON public.expense_categories
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- expenses
CREATE POLICY expenses_select ON public.expenses
  FOR SELECT USING (public.has_branch_access(branch_id));
CREATE POLICY expenses_insert ON public.expenses
  FOR INSERT WITH CHECK (public.has_branch_access(branch_id));
CREATE POLICY expenses_update ON public.expenses
  FOR UPDATE USING (public.has_branch_access(branch_id))
  WITH CHECK (public.has_branch_access(branch_id));
CREATE POLICY expenses_owner_delete ON public.expenses
  FOR DELETE USING (public.is_owner());

-- staff_tips
CREATE POLICY staff_tips_select ON public.staff_tips
  FOR SELECT USING (public.has_branch_access(branch_id));
CREATE POLICY staff_tips_insert ON public.staff_tips
  FOR INSERT WITH CHECK (public.has_branch_access(branch_id));
CREATE POLICY staff_tips_update ON public.staff_tips
  FOR UPDATE USING (public.has_branch_access(branch_id))
  WITH CHECK (public.has_branch_access(branch_id));
CREATE POLICY staff_tips_owner_delete ON public.staff_tips
  FOR DELETE USING (public.is_owner());

-- incentive_settings (owner configures; managers can read for assigned branch)
CREATE POLICY incentive_settings_read ON public.incentive_settings
  FOR SELECT USING (
    public.is_owner() OR branch_id IS NULL OR public.has_branch_access(branch_id)
  );
CREATE POLICY incentive_settings_owner_write ON public.incentive_settings
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- package_incentives
CREATE POLICY package_incentives_select ON public.package_incentives
  FOR SELECT USING (public.has_branch_access(branch_id));
CREATE POLICY package_incentives_insert ON public.package_incentives
  FOR INSERT WITH CHECK (public.has_branch_access(branch_id));
CREATE POLICY package_incentives_update ON public.package_incentives
  FOR UPDATE USING (public.is_owner()) WITH CHECK (public.is_owner());
CREATE POLICY package_incentives_delete ON public.package_incentives
  FOR DELETE USING (public.is_owner());

-- revenue_entries (Owner-only consolidated/branch financial ledger)
CREATE POLICY revenue_owner_only ON public.revenue_entries
  FOR ALL USING (public.is_owner()) WITH CHECK (public.is_owner());

-- audit_logs (Owner reads all; append-only for authenticated mutations)
CREATE POLICY audit_logs_owner_read ON public.audit_logs
  FOR SELECT USING (public.is_owner());
CREATE POLICY audit_logs_insert ON public.audit_logs
  FOR INSERT WITH CHECK (actor_user_id = auth.uid());
