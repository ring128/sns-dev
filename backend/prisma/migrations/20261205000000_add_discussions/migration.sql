CREATE TABLE "Opinion" (
  "id" SERIAL PRIMARY KEY,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "topicId" INTEGER NOT NULL REFERENCES "Topic"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "authorId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "Opinion_topicId_createdAt_idx" ON "Opinion"("topicId", "createdAt");
CREATE INDEX "Opinion_authorId_createdAt_idx" ON "Opinion"("authorId", "createdAt");
CREATE TABLE "Empathy" (
  "opinionId" INTEGER NOT NULL REFERENCES "Opinion"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  PRIMARY KEY ("opinionId", "userId")
);
CREATE INDEX "Empathy_userId_idx" ON "Empathy"("userId");
CREATE TABLE "Notification" (
  "id" SERIAL PRIMARY KEY,
  "kind" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "readAt" TIMESTAMP(3),
  "recipientId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "actorId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "opinionId" INTEGER NOT NULL REFERENCES "Opinion"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Notification_recipientId_actorId_opinionId_kind_key" ON "Notification"("recipientId", "actorId", "opinionId", "kind");
CREATE INDEX "Notification_recipientId_createdAt_idx" ON "Notification"("recipientId", "createdAt");
