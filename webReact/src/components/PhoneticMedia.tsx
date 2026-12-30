import { useState } from 'react'
import styles from './PhoneticMedia.module.css'

const MOUTH_BASE = `${import.meta.env.BASE_URL}mouth/`
const VIDEO_BASE = `${import.meta.env.BASE_URL}video/`

interface PhoneticMediaProps {
  symbol: string
  mouthImage: string | null
  videoFile: string | null
  tip: string | null
}

/**
 * 口型发音演示区：
 * - 若 public/video/{videoFile} 存在且能正常解码，自动切换为 <video> 播放器；
 * - 否则平滑回退到静态口型/舌位示意图（public/mouth/{mouthImage}），并提示视频预留路径。
 */
function PhoneticMedia({ symbol, mouthImage, videoFile, tip }: PhoneticMediaProps) {
  const [videoReady, setVideoReady] = useState(false)
  const [videoFailed, setVideoFailed] = useState(false)
  const [imageFailed, setImageFailed] = useState(false)

  const videoSrc = videoFile ? `${VIDEO_BASE}${videoFile}` : null
  const mouthSrc = mouthImage ? `${MOUTH_BASE}${mouthImage}` : null

  const showVideo = Boolean(videoSrc) && videoReady && !videoFailed
  const showImage = !showVideo && Boolean(mouthSrc) && !imageFailed

  return (
    <div className={styles.wrap}>
      <div className={styles.stage}>
        {videoSrc && !videoFailed && (
          <video
            className={showVideo ? styles.video : styles.videoProbe}
            src={videoSrc}
            poster={mouthSrc ?? undefined}
            controls={showVideo}
            preload="metadata"
            playsInline
            aria-label={`/${symbol}/ 的口型发音视频`}
            onLoadedMetadata={(event) => {
              const el = event.currentTarget
              // Vite SPA 回退可能返回 200 HTML，只有真正解析出画面尺寸才算视频可用
              if (el.videoWidth > 0) {
                setVideoReady(true)
              } else {
                setVideoFailed(true)
              }
            }}
            onError={() => setVideoFailed(true)}
          />
        )}

        {showImage && (
          <img
            className={styles.image}
            src={mouthSrc!}
            alt={`/${symbol}/ 的口型与舌位示意图`}
            onError={() => setImageFailed(true)}
          />
        )}

        {!showVideo && !showImage && (
          <div className={styles.placeholder}>
            <span className={styles.placeholderSymbol}>/{symbol}/</span>
            <p className={styles.placeholderText}>口型演示资源暂未放入</p>
          </div>
        )}
      </div>

      <div className={styles.meta}>
        <p className={styles.caption}>
          {showVideo ? '口型发音视频' : '口型与舌位示意图'}
          {tip && <span className={styles.captionTip}> · {tip}</span>}
        </p>
        {!showVideo && videoFile && (
          <p className={styles.reserve}>
            已预留视频位：放入 <code>webReact/public/video/{videoFile}</code> 后自动切换为视频播放
          </p>
        )}
      </div>
    </div>
  )
}

export default PhoneticMedia
