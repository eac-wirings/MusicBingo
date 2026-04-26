import { useEffect, useState } from 'react'

interface QRDisplayProps {
  playerCount: number
}

function QRDisplay({ playerCount }: QRDisplayProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('')
  const [joinUrl, setJoinUrl] = useState<string>('')

  useEffect(() => {
    async function generateQR() {
      const info = await window.api.getServerInfo()
      if (!info) return

      setJoinUrl(info.url)

      // Use dynamic import for qrcode in renderer
      try {
        const QRCode = await import('qrcode')
        const dataUrl = await QRCode.toDataURL(info.url, {
          width: 256,
          margin: 2,
          color: { dark: '#f5a623', light: '#1a1a2e' },
        })
        setQrDataUrl(dataUrl)
      } catch (err) {
        console.error('QR generation failed:', err)
      }
    }
    generateQR()
  }, [])

  return (
    <div className="qr-display">
      {qrDataUrl && <img src={qrDataUrl} alt="QR Code" className="qr-image" />}
      <p className="qr-url">{joinUrl}</p>
      <p className="qr-instructions">Scan with your phone to join</p>
      <div className="player-count-badge">{playerCount} player{playerCount !== 1 ? 's' : ''}</div>
    </div>
  )
}

export default QRDisplay
