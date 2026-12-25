-- 招待リンクの鍵を分ける前に作ったプロジェクトは、鍵がプロジェクトIDと同じままになっている（20261122100000_add_invite_token）。
-- プロジェクトIDを知っている人が招待リンクを作れてしまうので、推測できない乱数（122ビット）に置き換える。
-- 以前に配った招待リンクは使えなくなるが、参加済みのメンバーには影響しない
UPDATE "Project" SET "inviteToken" = replace(gen_random_uuid()::text, '-', '') WHERE "inviteToken" = "id";
