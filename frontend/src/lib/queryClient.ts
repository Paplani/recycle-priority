import { QueryClient } from '@tanstack/react-query'

// 저절로 다시 부르는 기능은 모두 끈다. 사람이 하지 않은 요청이 로그인 시간을 늘리지 않게 한다.
// networkMode: 인터넷이 끊겨도 localhost 서버는 부를 수 있다.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      networkMode: 'always',
    },
    mutations: { retry: false, networkMode: 'always' },
  },
})
