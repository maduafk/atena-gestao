import { Prisma } from '@prisma/client'
import { Decimal } from '@prisma/client/runtime/library'
import DecimalJS from 'decimal.js'

type Tx = Prisma.TransactionClient

/**
 * Distribui um pagamento entre as parcelas em aberto da fatura (as mais antigas primeiro).
 * Com `onlyInstallmentIds`, só essas parcelas recebem o pagamento (as outras continuam em aberto).
 * Marca como pagas as parcelas que ficarem cobertas por inteiro.
 */
export async function allocatePayment(tx: Tx, input: {
  userId: string
  cardId: string
  statementMonth: Date
  paymentId: string
  amount: DecimalJS
  onlyInstallmentIds?: string[]
}) {
  const openInstallments = await tx.cardInstallment.findMany({
    where: {
      cardId: input.cardId,
      userId: input.userId,
      statementMonth: input.statementMonth,
      status: 'open',
      ...(input.onlyInstallmentIds ? { id: { in: input.onlyInstallmentIds } } : {}),
    },
    orderBy: [{ installmentNumber: 'asc' }, { createdAt: 'asc' }],
  })

  let remaining = input.amount
  for (const installment of openInstallments) {
    if (remaining.lessThanOrEqualTo(0)) break

    const allocatedAgg = await tx.cardPaymentAllocation.aggregate({
      where: { installmentId: installment.id },
      _sum: { amount: true },
    })
    const alreadyAllocated = new DecimalJS(allocatedAgg._sum.amount?.toString() || '0')
    const installmentAmount = new DecimalJS(installment.amount.toString())
    const remainingOnInstallment = installmentAmount.minus(alreadyAllocated)
    if (remainingOnInstallment.lessThanOrEqualTo(0)) continue

    const allocationAmount = DecimalJS.min(remaining, remainingOnInstallment)
    await tx.cardPaymentAllocation.create({
      data: {
        userId: input.userId,
        paymentId: input.paymentId,
        installmentId: installment.id,
        amount: new Decimal(allocationAmount.toString()),
      },
    })

    if (alreadyAllocated.plus(allocationAmount).greaterThanOrEqualTo(installmentAmount)) {
      await tx.cardInstallment.update({ where: { id: installment.id }, data: { status: 'paid' } })
    }
    remaining = remaining.minus(allocationAmount)
  }
}

/** Apaga um pagamento e reabre as parcelas que ele cobria. */
export async function removePayment(tx: Tx, paymentId: string) {
  const allocations = await tx.cardPaymentAllocation.findMany({ where: { paymentId }, select: { installmentId: true } })
  await tx.cardPayment.delete({ where: { id: paymentId } })

  for (const { installmentId } of allocations) {
    const installment = await tx.cardInstallment.findUnique({ where: { id: installmentId } })
    if (!installment) continue
    const allocatedAgg = await tx.cardPaymentAllocation.aggregate({
      where: { installmentId },
      _sum: { amount: true },
    })
    const allocated = new DecimalJS(allocatedAgg._sum.amount?.toString() || '0')
    if (allocated.lessThan(installment.amount.toString()) && installment.status === 'paid') {
      await tx.cardInstallment.update({ where: { id: installmentId }, data: { status: 'open' } })
    }
  }
}
