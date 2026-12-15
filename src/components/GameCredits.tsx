import { useRef } from 'react'

export function GameCredits() {
  const dialog = useRef<HTMLDialogElement>(null)
  return <footer className="entrance-credits">
    <button type="button" className="entrance-credits-trigger" data-sfx="open"
      onClick={() => dialog.current?.showModal()}>クレジット</button>
    <dialog ref={dialog} className="entrance-credits-dialog" aria-labelledby="game-credits-title">
      <h2 id="game-credits-title">クレジット</h2>
      <dl>
        <dt>対戦BGM</dt>
        <dd><a href="https://peritune.com/blog/2019/03/01/prairie4/" target="_blank" rel="noreferrer">Prairie4</a> ／ むつき醒（PeriTune）</dd>
        <dt>ライセンス</dt>
        <dd><a href="https://creativecommons.org/licenses/by/4.0/deed.ja" target="_blank" rel="noreferrer">CC BY 4.0</a></dd>
      </dl>
      <p>ゲーム用にループの長さとつなぎ目を調整しています。</p>
      <form method="dialog"><button type="submit" className="entrance-back" data-sfx="back">閉じる</button></form>
    </dialog>
  </footer>
}
