import test from 'node:test'
import assert from 'node:assert/strict'
import { detectInstallment, parseBankDate, parseBankFile, parseMoney, looksLikeCardBillPayment } from './bank-import'
import { guessCategory, descriptionKey } from './categorize'

test('lê valores no formato brasileiro e no formato com ponto', () => {
  assert.equal(parseMoney('1.234,56'), 1234.56)
  assert.equal(parseMoney('-45,90'), -45.9)
  assert.equal(parseMoney('R$ 12,00'), 12)
  assert.equal(parseMoney('-1234.56'), -1234.56)
  assert.equal(parseMoney('1,234.56'), 1234.56)
  assert.equal(parseMoney('1.000'), 1000)
  assert.equal(parseMoney('(10,00)'), -10)
  assert.equal(parseMoney('abc'), null)
})

test('lê datas dos bancos', () => {
  assert.equal(parseBankDate('15/11/2026'), '2026-11-15')
  assert.equal(parseBankDate('15/11/26'), '2026-11-15')
  assert.equal(parseBankDate('2026-11-15'), '2026-11-15')
  assert.equal(parseBankDate('20261115120000[-3:BRT]'), '2026-11-15')
  assert.equal(parseBankDate('31/02/2026'), null)
})

test('detecta parcela na descrição', () => {
  assert.deepEqual(detectInstallment('Magazine Luiza - Parcela 2/10'), { current: 2, total: 10, base: 'Magazine Luiza' })
  assert.deepEqual(detectInstallment('LOJA XYZ PARC 03/06'), { current: 3, total: 6, base: 'LOJA XYZ' })
  assert.deepEqual(detectInstallment('Netshoes 1/3'), { current: 1, total: 3, base: 'Netshoes' })
  assert.equal(detectInstallment('Uber *Trip'), null)
  assert.equal(detectInstallment('Cinema 24/7'), null)
})

test('fatura CSV do Nubank: compra positiva é gasto e pagamento é entrada', () => {
  const csv = 'date,title,amount\n2026-11-03,Ifood *Restaurante,45.90\n2026-11-05,Magazine Luiza - Parcela 2/10,120.00\n2026-11-08,Pagamento recebido,-800.00\n'
  const result = parseBankFile('Nubank_2026-12-10.csv', csv)
  assert.equal(result.format, 'nubank-fatura')
  assert.equal(result.rows.length, 3)
  assert.equal(result.rows[0].direction, 'out')
  assert.equal(result.rows[0].amount, '45.90')
  assert.deepEqual(result.rows[1].installment, { current: 2, total: 10 })
  assert.equal(result.rows[1].baseDescription, 'Magazine Luiza')
  assert.equal(result.rows[2].direction, 'in')
})

test('extrato CSV com ponto e vírgula e vírgula decimal', () => {
  const csv = 'Extrato conta corrente\nData;Histórico;Valor\n01/11/2026;PIX RECEBIDO FULANO;1.500,00\n02/11/2026;SUPERMERCADO BOM PRECO;-230,45\n'
  const result = parseBankFile('extrato.csv', csv)
  assert.equal(result.rows.length, 2)
  assert.equal(result.rows[0].direction, 'in')
  assert.equal(result.rows[0].amount, '1500.00')
  assert.equal(result.rows[1].direction, 'out')
  assert.equal(result.rows[1].amount, '230.45')
})

test('extrato com colunas separadas de crédito e débito', () => {
  const csv = 'Data;Descrição;Crédito;Débito\n05/11/2026;Salario;3000,00;\n06/11/2026;Farmacia;;55,10\n'
  const result = parseBankFile('extrato.csv', csv)
  assert.equal(result.rows[0].direction, 'in')
  assert.equal(result.rows[1].direction, 'out')
  assert.equal(result.rows[1].amount, '55.10')
})

test('OFX de banco com tags sem fechamento', () => {
  const ofx = `OFXHEADER:100
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>0260<ACCTID>123</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261110000000[-3:BRT]
<TRNAMT>-89.90
<FITID>abc123
<MEMO>Compra no débito - Drogasil
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261111000000[-3:BRT]
<TRNAMT>250.00
<FITID>def456
<MEMO>Transferência recebida
</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`
  const result = parseBankFile('extrato.ofx', ofx)
  assert.equal(result.format, 'ofx')
  assert.equal(result.rows.length, 2)
  assert.equal(result.rows[0].direction, 'out')
  assert.equal(result.rows[0].date, '2026-11-10')
  assert.ok(result.rows[0].externalId.endsWith(':abc123'))
  assert.equal(result.rows[1].direction, 'in')
})

test('duas compras iguais no mesmo dia viram identificadores diferentes', () => {
  const csv = 'date,title,amount\n2026-11-03,Cafe,8.00\n2026-11-03,Cafe,8.00\n'
  const result = parseBankFile('fatura.csv', csv)
  assert.notEqual(result.rows[0].externalId, result.rows[1].externalId)
})

test('sugere categoria pelo nome do estabelecimento', () => {
  assert.equal(guessCategory('IFOOD *RESTAURANTE'), 'Restaurantes e delivery')
  assert.equal(guessCategory('Uber *Trip Help.Uber.com'), 'Transporte')
  assert.equal(guessCategory('Drogasil 1234'), 'Farmácia')
  assert.equal(guessCategory('Netflix.com'), 'Assinaturas')
  assert.equal(guessCategory('Supermercado Pão de Açúcar'), 'Mercado')
  assert.equal(guessCategory('Loja qualquer'), 'Outros')
  assert.equal(guessCategory('PIX RECEBIDO MARIA', 'income'), 'Pix recebido')
})

test('reconhece pagamento de fatura no extrato da conta', () => {
  assert.ok(looksLikeCardBillPayment('Pagamento de fatura'))
  assert.ok(looksLikeCardBillPayment('PGTO FATURA CARTAO'))
  assert.ok(!looksLikeCardBillPayment('Pagamento conta de luz'))
})

test('chave de descrição ignora parcela e acento', () => {
  assert.equal(descriptionKey('Magazine Luíza - Parcela 2/10'), descriptionKey('MAGAZINE LUIZA'))
})
