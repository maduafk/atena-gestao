import { normalizeText } from './bank-import'

// Palavras que aparecem no nome do estabelecimento na fatura/extrato.
const SPENDING_RULES: [string, string[]][] = [
  ['Restaurantes e delivery', ['ifood', 'rappi', 'restaurante', 'lanchonete', 'burger', 'mcdonald', 'mc donald', 'pizza', 'sushi', 'starbucks', 'outback', 'habib', 'subway', 'ze delivery', 'churrasc', 'hamburg', 'bk brasil', 'giraffas', 'spoleto', 'coco bambu', 'boteco', 'cafeteria']],
  ['Mercado', ['mercado', 'supermerc', 'atacad', 'assai', 'carrefour', 'pao de acucar', 'hortifruti', 'sacolao', 'makro', 'sams club', 'oba hort', 'st marche', 'condor', 'savegnago', 'guanabara', 'zaffari', 'angeloni']],
  ['Alimentação', ['padaria', 'panificadora', 'acougue', 'doceria', 'sorveteria', 'confeitaria', 'emporio', 'quitanda']],
  ['Combustível', ['posto ', 'auto posto', 'shell', 'ipiranga', 'petrobras', 'br mania', 'combust', 'gasolina']],
  ['Transporte', ['uber', '99app', '99 pop', '99pop', '99 tecnologia', 'cabify', 'metro', 'onibus', 'bilhete unico', 'sptrans', 'estacionamento', 'estapar', 'pedagio', 'sem parar', 'conectcar', 'veloe', 'taxi', 'indriver']],
  ['Assinaturas', ['netflix', 'spotify', 'amazon prime', 'prime video', 'disney', 'hbo', 'globoplay', 'youtube', 'apple.com', 'icloud', 'google one', 'deezer', 'paramount', 'crunchyroll', 'chatgpt', 'openai', 'microsoft 365', 'adobe', 'canva', 'claude.ai', 'anthropic']],
  ['Contas e serviços', ['enel', 'sabesp', 'copel', 'cemig', 'light s', 'comgas', 'claro', 'vivo', 'tim ', 'oi fibra', 'net servicos', 'internet', 'energia', 'saneamento', 'celesc', 'coelba', 'cpfl', 'neoenergia', 'equatorial']],
  ['Farmácia', ['drogaria', 'farmacia', 'droga raia', 'drogasil', 'pague menos', 'panvel', 'pacheco', 'drogao', 'nissei']],
  ['Saúde', ['hospital', 'clinica', 'laborat', 'medic', 'odonto', 'dentista', 'unimed', 'amil', 'hapvida', 'sulamerica', 'psicolog', 'exame', 'fleury', 'dasa', 'academia', 'smart fit', 'smartfit', 'bluefit', 'gympass', 'wellhub']],
  ['Educação', ['escola', 'faculdade', 'curso', 'udemy', 'alura', 'livraria', 'colegio', 'universidade', 'mensalidade', 'duolingo', 'coursera']],
  ['Vestuário', ['renner', 'riachuelo', 'c&a', 'cea ', 'zara', 'hering', 'centauro', 'netshoes', 'marisa', 'youcom', 'nike', 'adidas', 'havaianas']],
  ['Compras', ['amazon', 'mercado livre', 'mercadolivre', 'mercadopago', 'magalu', 'magazine luiza', 'shopee', 'aliexpress', 'americanas', 'casas bahia', 'shein', 'kabum', 'temu', 'ponto frio']],
  ['Beleza e cuidados', ['salao', 'barbearia', 'cabeleir', 'boticario', 'natura', 'sephora', 'estetica', 'manicure', 'perfumaria', 'eudora']],
  ['Casa', ['leroy', 'telhanorte', 'tok stok', 'tokstok', 'camicado', 'etna', 'madeira', 'construcao', 'ferragens', 'home center']],
  ['Pets', ['petz', 'cobasi', 'veterinar', 'petlove', 'pet shop', 'petshop']],
  ['Viagem', ['hotel', 'airbnb', 'booking', 'latam', 'gol linhas', 'azul linhas', 'decolar', '123milhas', 'passagem', 'rodoviaria', 'pousada', 'hostel']],
  ['Lazer', ['cinema', 'cinemark', 'ingresso', 'sympla', 'eventim', 'steam', 'playstation', 'xbox', 'nintendo', 'teatro', 'parque', 'kinoplex', 'bar ']],
  ['Impostos e taxas', ['iof', 'tarifa', 'anuidade', 'juros', 'multa', 'ipva', 'iptu', 'darf', 'encargo']],
  ['Investimentos', ['aplicacao', 'tesouro direto', 'cdb', 'corretora']],
]

const INCOME_RULES: [string, string[]][] = [
  ['Salário', ['salario', 'folha', 'pagamento de salario', 'proventos']],
  ['Reembolso', ['estorno', 'reembolso', 'devolucao', 'cashback']],
  ['Rendimentos', ['rendimento', 'juros sobre', 'dividendo']],
  ['Pix recebido', ['pix recebido', 'transferencia recebida', 'ted recebida', 'transf recebida', 'recebido']],
]

export function guessCategory(description: string, kind: 'spending' | 'income' = 'spending'): string {
  const text = ` ${normalizeText(description)} `
  const rules = kind === 'income' ? INCOME_RULES : SPENDING_RULES
  for (const [category, words] of rules) {
    if (words.some(word => text.includes(word))) return category
  }
  return 'Outros'
}

/** Chave para comparar descrições: sem acento, sem números soltos e sem "parcela x/y". */
export function descriptionKey(description: string): string {
  return normalizeText(description)
    .replace(/\[emprestimo\]/g, '')
    .replace(/parcela\s*\d+\s*(\/|de)\s*\d+/g, '')
    .replace(/\b\d+\s*\/\s*\d+\b/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
