import { useEffect, useRef, useState } from 'react'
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
  const mountedRef = useRef(true)

  // 用 ref 存储回调，避免回调变化触发重连
  const onTaskUpdateRef = useRef(onTaskUpdate)
  const onStreamChunkRef = useRef(onStreamChunk)
  onTaskUpdateRef.current = onTaskUpdate
  onStreamChunkRef.current = onStreamChunk

  useEffect(() => {
    mountedRef.current = true

    function connect() {
      // 防止重复连接
      if (wsRef.current?.readyState === WebSocket.OPEN || wsRef.current?.readyState === WebSocket.CONNECTING) {
        return
      }

      const ws = new WebSocket(WS_URL)
      wsRef.current = ws

      ws.onopen = () => {
        if (!mountedRef.current) return
        setConnected(true)
      }

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data)
          if (data.type === 'state_change') {
            const msg = data as StateChangeMessage
            onTaskUpdateRef.current(msg.task)
          } else if (data.type === 'agent_stream' && onStreamChunkRef.current) {
            const msg = data as AgentStreamMessage
            onStreamChunkRef.current({
              task_id: msg.task_id,
              agent: msg.agent,
              chunk: msg.chunk,
              phase: msg.phase,
            })
          }
        } catch {
          // 消息解析失败，忽略
        }
      }

      ws.onclose = () => {
        if (!mountedRef.current) return
        setConnected(false)
        reconnectTimer.current = window.setTimeout(connect, 3000)
      }

      ws.onerror = () => {
        ws.close()
      }
    }

    connect()

    return () => {
      mountedRef.current = false
      clearTimeout(reconnectTimer.current)
      if (wsRef.current) {
        wsRef.current.onclose = null // 防止卸载后触发重连
        wsRef.current.close()
        wsRef.current = null
      }
    }
  }, []) // 空依赖：只连接一次

  return { connected }
}
