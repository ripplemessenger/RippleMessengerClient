export const MainNetURL = 'wss://xrplcluster.com'
export const MainNetS1URL = 'wss://s1.ripple.com'
export const MainNetS2URL = 'wss://s2.ripple.com'
export const TestNetURL = 'wss://s.altnet.rippletest.net:51233'

export interface ServerOption {
  value: string
  label: string
}

export const ServerOptions: ServerOption[] = [
  { value: MainNetURL, label: `Main Net: ${MainNetURL}` },
  { value: MainNetS1URL, label: `Main Net: ${MainNetS1URL}` },
  { value: MainNetS2URL, label: `Main Net: ${MainNetS2URL}` },
  { value: TestNetURL, label: `Test Net: ${TestNetURL}` }
]
