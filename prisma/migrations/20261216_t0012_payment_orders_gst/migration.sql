-- T-0012: Additive GST tracking columns on payment_orders
-- Wallet GST rule (Constitution): 18% added ON TOP of recharge (pay 118, get 100 credit).
-- GST is a pass-through tax liability, never platform revenue or wallet credit.

ALTER TABLE payment_orders
  ADD COLUMN IF NOT EXISTS base_amount DECIMAL(18, 2),
  ADD COLUMN IF NOT EXISTS gst_percentage DECIMAL(5, 2) NOT NULL DEFAULT 18.00,
  ADD COLUMN IF NOT EXISTS gst_amount DECIMAL(18, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS total_payable DECIMAL(18, 2);

-- Safely backfill historical orders where amount equaled both base credit and gateway total (0 tracked GST)
UPDATE payment_orders
SET
  base_amount = COALESCE(base_amount, amount),
  total_payable = COALESCE(total_payable, amount)
WHERE base_amount IS NULL OR total_payable IS NULL;
