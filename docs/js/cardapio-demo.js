/*
 * Cardápio de DEMONSTRAÇÃO — usado só enquanto o Supabase não estiver configurado.
 * Nomes, descrições e preços são EXEMPLOS: o cardápio real fica na tabela
 * "produtos" do Supabase (veja supabase/schema.sql).
 */
window.CARDAPIO_DEMO = [
  { id: 1,  categoria: "burgers", nome: "Brabo Clássico",        descricao: "Pão brioche, blend 160 g, queijo prato, alface, tomate e molho da casa.", preco: 29.90 },
  { id: 2,  categoria: "burgers", nome: "Rainha da Brasa",       descricao: "Pão brioche, blend 160 g, cheddar cremoso, cebola caramelizada e bacon.", preco: 36.90 },
  { id: 3,  categoria: "burgers", nome: "Brabo Bacon",           descricao: "Pão brioche, blend 160 g, muito bacon crocante, queijo e maionese defumada.", preco: 34.90 },
  { id: 4,  categoria: "burgers", nome: "Brabo Duplo",           descricao: "Dois blends de 160 g, dobro de queijo, picles e molho da casa.", preco: 42.90 },
  { id: 5,  categoria: "burgers", nome: "Brabo Crispy",          descricao: "Frango empanado crocante, queijo, alface e maionese de ervas.", preco: 31.90 },

  { id: 6,  categoria: "dogs",    nome: "Dog Tradicional",       descricao: "Pão, salsicha, molho, milho, ervilha, batata palha e queijo ralado.", preco: 16.90 },
  { id: 7,  categoria: "dogs",    nome: "Dog Brabo",             descricao: "Duas salsichas, cheddar cremoso, bacon, batata palha e molho da casa.", preco: 22.90 },
  { id: 8,  categoria: "dogs",    nome: "Dog Calabresa",         descricao: "Salsicha, calabresa acebolada, queijo e vinagrete.", preco: 21.90 },

  { id: 9,  categoria: "batatas", nome: "Batata Clássica",       descricao: "Porção de batata frita sequinha com sal.", preco: 18.90 },
  { id: 10, categoria: "batatas", nome: "Batata Cheddar & Bacon", descricao: "Batata frita coberta com cheddar cremoso e bacon crocante.", preco: 28.90 },
  { id: 11, categoria: "batatas", nome: "Batata Rústica",        descricao: "Batata com casca, alecrim e alho, acompanha maionese da casa.", preco: 24.90 },
  { id: 12, categoria: "batatas", nome: "Batata Calabresa",      descricao: "Batata frita com calabresa acebolada e queijo.", preco: 27.90 },

  { id: 13, categoria: "bebidas", nome: "Refrigerante lata",     descricao: "350 ml. Escolha o sabor nas observações.", preco: 6.00 },
  { id: 14, categoria: "bebidas", nome: "Refrigerante 2 L",      descricao: "Escolha o sabor nas observações.", preco: 14.00 },
  { id: 15, categoria: "bebidas", nome: "Suco natural",          descricao: "500 ml. Escolha a fruta nas observações.", preco: 10.00 },
  { id: 16, categoria: "bebidas", nome: "Água mineral",          descricao: "500 ml, com ou sem gás.", preco: 4.00 }
];

window.CARDAPIO_DEMO.push(
  { id: 17, categoria: "combos", nome: "Combo Brabo", descricao: "O clássico completo para matar a fome.", preco: 49.90,
    itens_combo: [{ id: 1, qtd: 1 }, { id: 9, qtd: 1 }, { id: 13, qtd: 1 }] },
  { id: 18, categoria: "combos", nome: "Combo Casal", descricao: "Para dividir (ou não).", preco: 109.90,
    itens_combo: [{ id: 2, qtd: 2 }, { id: 10, qtd: 1 }, { id: 14, qtd: 1 }] }
);

// Categorias de DEMONSTRAÇÃO (as reais ficam na tabela "categorias" e a dona edita pelo painel)
window.CATEGORIAS_DEMO = [
  { slug: "combos",  nome: "Combos",         subtitulo: "Leve mais, pague menos",  ordem: 1, ativo: true, eh_combo: true },
  { slug: "burgers", nome: "Os Brabos",      subtitulo: "Hambúrgueres artesanais", ordem: 2, ativo: true, eh_combo: false },
  { slug: "dogs",    nome: "Dogs da Casa",   subtitulo: "Cachorro-quente",         ordem: 3, ativo: true, eh_combo: false },
  { slug: "batatas", nome: "Batatas Brabas", subtitulo: "Batatas fritas",          ordem: 4, ativo: true, eh_combo: false },
  { slug: "bebidas", nome: "Geladas",        subtitulo: "Bebidas",                 ordem: 5, ativo: true, eh_combo: false }
];

// Adicionais de DEMONSTRAÇÃO (os reais a dona cadastra no painel → Cardápio → Adicionais)
window.CARDAPIO_DEMO.forEach((p) => { p.aceita_adicionais = p.categoria !== 'bebidas'; p.adicionais_gratis = p.id === 10 ? 3 : 0; });
window.ADICIONAIS_DEMO = [
  { id: 1, nome: 'Bacon', preco: 4.00 },
  { id: 2, nome: 'Cheddar', preco: 3.00 },
  { id: 3, nome: 'Ovo', preco: 2.00 },
  { id: 4, nome: 'Blend extra 180 g', preco: 9.00 },
  { id: 5, nome: 'Cream cheese', preco: 3.50 }
];
