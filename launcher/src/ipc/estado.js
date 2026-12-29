// Estado compartido por las distintas áreas


const S = {
  win: null,
  me: null,
  playing: false,
  playingCode: null,
  installing: false,
  wasMissing: false,
  freshInstall: false,
  glog: { code: null, lines: [], dropped: 0, pend: "", queue: [], timer: null, pendTimer: null },
  uploading: 0,
};

const send = (ch, p) => S.win && S.win.webContents.send(ch, p);
const fail = (e) => ({ ok: false, error: e.message, expired: e.status === 401 });

module.exports = { S, send, fail };
