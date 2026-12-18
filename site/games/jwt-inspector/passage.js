// Fictional bearer credential. Only its lifecycle is saved, never the token.
export const slip = 't4p7Qm2V_Bk8sG92Wn5aD0fL';

const offer = {
  when:'4日目　／　正午の窓口', title:'ミオの預かり物',
  story:'ミオが通行証とは別に、文字列だけを印刷した紙片をそっと置いた。「これ、預かってくれない？　いつかあなたにも必要になるから」',
  options:[['受け取る','held'], ['受け取りを断る','refused']]
};
const search = {
  when:'8日目　／　灯ノ浦日報 号外', title:'無記名の乗船許可証、回収へ',
  story:'「不審な文字列が記された紙片は、今朝の勤務前に提出せよ。所持者は事情聴取の対象とする」。窓口の隣に回収箱が置かれた。',
  options:[['政府に提出する','surrendered'], ['持ち続ける','kept']]
};
const pier = {
  when:'14日目　／　閉鎖後の桟橋', title:'時刻表にない船',
  story:'霧の奥に、国旗も潮目の旗も掲げていない船がいる。手すりには小さな端末がひとつ。「許可証を提示した方は、そのまま乗船してください」',
  options:[['窓口に戻る','stayed'], ['紙片のトークンを提示する','used']]
};

// The filing point is the number of completed inspections. A pending choice
// survives reload without counting as a passenger or changing the audit.
export function passage(count, state) {
  if (count === 11 && state === 'none') return offer;
  if (count === 21 && state === 'held') return search;
  if (count === 42 && state === 'kept') return pier;
  return null;
}

export function restoreItem(count, state) {
  if (count >= 11 && state === 'refused') return state;
  if (count >= 11 && count <= 21 && state === 'held') return state;
  if (count >= 21 && ['surrendered','kept'].includes(state)) return state;
  if (count === 42 && ['used','stayed'].includes(state)) return state;
  return 'none';
}

// Simulated introspection by the ship's terminal, not a JWT decoder.
export const boardingReceipt = {active:true, scope:'ferry:board'};

export function inspectPass(value, count, state) {
  if (value !== slip || passage(count,state) !== pier) return {active:false};
  return boardingReceipt;
}
