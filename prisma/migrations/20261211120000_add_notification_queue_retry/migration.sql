-- AlterTable
ALTER TABLE `concert_notification_queue` ADD COLUMN `attempts` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `last_error` VARCHAR(500) NULL,
    ADD COLUMN `next_retry_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    ADD COLUMN `status` ENUM('PENDING', 'DONE', 'DEAD') NOT NULL DEFAULT 'PENDING';

-- 이미 처리된 행은 DONE으로 옮겨 재발송되지 않게 한다
UPDATE `concert_notification_queue` SET `status` = 'DONE' WHERE `processed` = true;

-- CreateIndex
CREATE INDEX `concert_notification_queue_status_next_retry_at_idx` ON `concert_notification_queue`(`status`, `next_retry_at`);
