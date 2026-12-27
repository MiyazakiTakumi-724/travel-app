-- 支払いを直せるのは幹事だけにしたので、追加した人は使わなくなった
ALTER TABLE "Payment" DROP COLUMN "createdById";
