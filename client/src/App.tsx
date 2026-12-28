import { useEffect, useState } from "react";
const SPLASH_IMAGE = "/art/splash-screen.webp";
export default function App() {
  const [imageReady, setImageReady] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => {
    const image = new Image();
    image.src = SPLASH_IMAGE;
    image.onload = () => setImageReady(true);
    image.onerror = () => setImageFailed(true);
  }, []);
  return <main className="splash" aria-label="РАЙОН: СВОИ">
    <div className="splash__art" aria-hidden="true">
      {!imageFailed && <img className={imageReady ? "splash__image splash__image--ready" : "splash__image"} src={SPLASH_IMAGE} alt="" onLoad={() => setImageReady(true)} onError={() => setImageFailed(true)} />}
    </div>
    {imageFailed ? <section className="splash__error" role="alert">
      <strong>РАЙОН: СВОИ</strong><span>Не удалось загрузить заставку.</span>
      <button onClick={() => window.location.reload()}>Повторить</button>
    </section> : <div className={imageReady ? "splash__loading splash__loading--ready" : "splash__loading"} aria-live="polite">
      <span className="splash__loading-label">{imageReady ? "ГОТОВИМ ТВОЙ РАЙОН" : "ЗАГРУЗКА..."}</span>
      <span className="splash__track"><span /></span>
    </div>}
  </main>;
}