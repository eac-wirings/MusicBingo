interface PlayerInfo {
  id: string
  name: string
  avatar?: string
  markCount: number
  connected: boolean
  score?: number
}

interface PlayerListProps {
  players: PlayerInfo[]
}

function PlayerList({ players }: PlayerListProps) {
  return (
    <div className="player-list">
      <h3>Players ({players.length})</h3>
      <ul>
        {players.map(p => (
          <li key={p.id} className={`player-item ${p.connected ? '' : 'disconnected'}`}>
            <span className="player-dot" />
            {p.avatar && <span className="player-avatar">{p.avatar}</span>}
            <span className="player-name-text">{p.name}</span>
            <span className="player-marks">{p.score ? `${p.score}pts` : `${p.markCount}`}</span>
          </li>
        ))}
        {players.length === 0 && (
          <li className="player-item empty">Waiting for players to join...</li>
        )}
      </ul>
    </div>
  )
}

export default PlayerList
