-- 精算に入れない支払い（差し入れなど）。記録には残し、計算からは外す
ALTER TABLE "Payment" ADD COLUMN "excluded" BOOLEAN NOT NULL DEFAULT false;
