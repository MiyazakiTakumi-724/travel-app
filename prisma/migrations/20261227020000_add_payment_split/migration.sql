-- 詳細割り勘。人ごとの割合（ふつうを100とする）と、お酒代（お酒を飲まない人を自動で外す）を持てるようにする
ALTER TABLE "Payment" ADD COLUMN "alcohol" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Payment" ADD COLUMN "weights" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "Participant" ADD COLUMN "noAlcohol" BOOLEAN NOT NULL DEFAULT false;
