import { useEffect, useRef, useCallback, useState } from 'react'
import type { StateChangeMessage, AgentStreamMessage, Task } from '../types'

const WS_URL = `ws://${window.location.hostname}:8000/ws`

export interface StreamChunk {
  task_id: number
  agent: string
  chunk: string
  phase: string
}

export function useWebSocket(
  onTaskUpdate: (task: Task) => void,
  onStreamChunk?: (chunk: StreamChunk) => void,
) {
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
        const data = JSON.parse(event.data)
        if (data.type === 'state_change') {
          const msg = data as StateChangeMessage
          onTaskUpdate(msg.task)
        } else if (data.type === 'agent_stream' && onStreamChunk) {
          const msg = data as AgentStreamMessage
          onStreamChunk({
            task_id: msg.task_id,
            agent: msg.agent,
            chunk: msg.chunk,
            phase: msg.phase,
          })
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

    ws.onerror = (event) => {
      console.error('[WS] 连接错误:', event)
      ws.close()
    }
  }, [onTaskUpdate, onStreamChunk])

  useEffect(() => {
    connect()
    return () => {
      clearTimeout(reconnectTimer.current)
      wsRef.current?.close()
    }
  }, [connect])

  return { connected }
}
