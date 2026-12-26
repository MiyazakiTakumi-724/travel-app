-- 支払いを追加した人。直したり消したりできるのは、この人と幹事だけにする
ALTER TABLE "Payment" ADD COLUMN "createdById" TEXT;
-- 今ある支払いは、だれが追加したかの記録がないので、払った人が追加したことにする
UPDATE "Payment" SET "createdById" = "payerId";
-- 追加した人がプロジェクトを抜けても、支払いは残す
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Participant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
