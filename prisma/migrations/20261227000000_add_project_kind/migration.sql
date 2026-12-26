-- プロジェクトの種類。"trip"（旅行）か "other"（バーベキューや飲み会など、1日だけの集まり）。
-- これまでのプロジェクトは、すべて「旅行」のままにする
ALTER TABLE "Project" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'trip';
