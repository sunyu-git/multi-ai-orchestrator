import { useEffect, useRef, useCallback, useState } from 'react'
import type { StateChangeMessage, Task } from '../types'

const WS_URL = `ws://${window.location.hostname}:8000/ws`

export function useWebSocket(onTaskUpdate: (task: Task) => void) {
  const wsRef = useRef<WebSocket | null>(null)
  const [connected, setConnected] = useState(false)
  const reconnectTimer = useRef<number | undefined>(undefined)

  const connect = useCallback(() => {
    const ws = new WebSocket(WS_URL)
    wsRef.current = ws

    ws.onopen = () => {
      setConnected(true)
      console.log('[WS] 已连接')
    }

    ws.onmessage = (event) => {
      try {
        const msg: StateChangeMessage = JSON.parse(event.data)
        if (msg.type === 'state_change') {
          onTaskUpdate(msg.task)
        }
      } catch {
        console.warn('[WS] 消息解析失败:', event.data)
      }
    }

    ws.onclose = () => {
      setConnected(false)
      console.log('[WS] 断开，3秒后重连...')
      reconnectTimer.current = window.setTimeout(connect, 3000)
    }

    ws.onerror = () => {
      ws.close()
    }
  }, [onTaskUpdate])

  useEffect(() => {
    connect()
    return () => {
      clearTimeout(reconnectTimer.current)
      wsRef.current?.close()
    }
  }, [connect])

  return { connected }
}
