-- New-user free trial: 5 paid question sets for free.
ALTER TABLE "users" ADD COLUMN "free_paid_set_used" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "app_settings"
  ADD COLUMN "free_paid_set_limit" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN "new_user_window_days" INTEGER NOT NULL DEFAULT 30;
