-- CreateEnum
CREATE TYPE "PaymentExceptionKind" AS ENUM ('NONE', 'OVERPAYMENT', 'LATE_PAYMENT', 'PAYMENT_AFTER_CANCELLATION');

-- CreateEnum
CREATE TYPE "RefundObligationReason" AS ENUM ('ORDER_CANCELLED', 'OVERPAYMENT', 'LATE_PAYMENT', 'PAYMENT_AFTER_CANCELLATION', 'RETURN_RECEIPT');

-- CreateEnum
CREATE TYPE "RefundObligationStatus" AS ENUM ('OPEN', 'PARTIALLY_REFUNDED', 'FULFILLED', 'VOIDED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "orderId" UUID,
    "method" "OrderMethod" NOT NULL,
    "amountVnd" DECIMAL(14,0) NOT NULL,
    "receivingAccount" VARCHAR(80) NOT NULL,
    "reference" VARCHAR(120) NOT NULL,
    "normalizedReference" VARCHAR(120) NOT NULL,
    "receivedAt" TIMESTAMPTZ(6) NOT NULL,
    "confirmedById" UUID NOT NULL,
    "note" VARCHAR(500),
    "exceptionKind" "PaymentExceptionKind" NOT NULL DEFAULT 'NONE',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payments_amount_vnd_positive" CHECK ("amountVnd" > 0)
);

-- CreateTable
CREATE TABLE "payment_allocations" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "amountVnd" DECIMAL(14,0) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payment_allocations_amount_vnd_positive" CHECK ("amountVnd" > 0)
);

-- CreateTable
CREATE TABLE "refund_obligations" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "paymentId" UUID,
    "reason" "RefundObligationReason" NOT NULL,
    "amountVnd" DECIMAL(14,0) NOT NULL,
    "status" "RefundObligationStatus" NOT NULL DEFAULT 'OPEN',
    "note" VARCHAR(500),
    "voidedReason" VARCHAR(500),
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refund_obligations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "refund_obligations_amount_vnd_positive" CHECK ("amountVnd" > 0)
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "obligationId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "amountVnd" DECIMAL(14,0) NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING',
    "reference" VARCHAR(120),
    "note" VARCHAR(500),
    "recordedById" UUID NOT NULL,
    "refundedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "refunds_amount_vnd_positive" CHECK ("amountVnd" > 0)
);

-- CreateIndex
CREATE UNIQUE INDEX "payments_receivingAccount_normalizedReference_key" ON "payments"("receivingAccount", "normalizedReference");

-- CreateIndex
CREATE INDEX "payments_orderId_receivedAt_idx" ON "payments"("orderId", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "payment_allocations_paymentId_orderId_key" ON "payment_allocations"("paymentId", "orderId");

-- CreateIndex
CREATE INDEX "payment_allocations_orderId_idx" ON "payment_allocations"("orderId");

-- CreateIndex
CREATE INDEX "refund_obligations_orderId_status_idx" ON "refund_obligations"("orderId", "status");

-- CreateIndex
CREATE INDEX "refunds_obligationId_status_idx" ON "refunds"("obligationId", "status");

-- CreateIndex
CREATE INDEX "refunds_orderId_createdAt_idx" ON "refunds"("orderId", "createdAt");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_obligations" ADD CONSTRAINT "refund_obligations_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_obligations" ADD CONSTRAINT "refund_obligations_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refund_obligations" ADD CONSTRAINT "refund_obligations_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_obligationId_fkey" FOREIGN KEY ("obligationId") REFERENCES "refund_obligations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
