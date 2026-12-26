-- 送金額を100円単位にまるめるか（幹事が切り替える）。今あるプロジェクトは1円単位のまま
ALTER TABLE "Project" ADD COLUMN "roundTo100" BOOLEAN NOT NULL DEFAULT false;
