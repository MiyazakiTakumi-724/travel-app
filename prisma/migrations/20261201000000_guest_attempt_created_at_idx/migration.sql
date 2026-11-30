-- 古い制限記録の削除（createdAt < ...）でインデックスを使えるようにする

-- CreateIndex
CREATE INDEX "GuestCodeAttempt_createdAt_idx" ON "GuestCodeAttempt"("createdAt");
