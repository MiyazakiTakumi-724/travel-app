-- 支払いを記録した人。直したり消したりできるのは、この人と幹事だけにする。
-- 今ある支払いは、だれが記録したか分からないので空のままにする（幹事だけが直せる）
ALTER TABLE "Payment" ADD COLUMN "createdById" TEXT;
-- 記録した人がプロジェクトを抜けても、支払いは残す
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "Participant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
