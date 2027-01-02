// ページの見た目の一覧。
// デザインを足すとき: ここに1行足し、style.css に .page[data-design=名前]::before を書く。
// side は左右の余白(ページ幅に対する割合)。綴じる側に飾りがあるデザインでは広めにとる。
export const DESIGNS = {
  plain: { name: 'シンプル', side: 0.06 },
  ring: { name: 'リングノート', side: 0.13 },
};
export const PAPERS = { sumi: ['墨', '#262c30'], shiro: ['白', '#f5f6f2'], hogan: ['方眼', '#cfe0e6'], ai: ['藍', '#28466a'], wakakusa: ['若草', '#b5cba0'], momo: ['桃', '#ecc6c8'], kraft: ['クラフト', '#b9966b'] };
// 余白に書く文字の色。auto は紙に合わせて読みやすい色になる
export const INKS = { auto: ['紙に合わせる', 'var(--on)'], aka: ['赤', '#d0432f'], ao: ['青', '#3f86c4'], ki: ['山吹', '#dd9d1a'], shiro: ['白', '#ffffff'] };
