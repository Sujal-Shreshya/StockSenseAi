import { io } from 'socket.io-client'

let socket

export function getMarketSocket() {
  if (!socket) {
    socket = io(window.location.origin, {
      path: '/socket.io',
      withCredentials: true,
      reconnection: true,
      reconnectionDelayMax: 5_000,
    })
  }
  return socket
}
