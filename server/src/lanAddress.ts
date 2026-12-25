import { createSocket } from 'dgram';
import { isIPv4 } from 'net';

/**
 * IPv4 address of the network interface used for outgoing traffic, i.e. the one
 * other devices on the same Wi-Fi can reach. Asking the OS for the route skips
 * virtual adapters (Hyper-V, WSL, Docker). Connecting a UDP socket sends no data.
 */
export function findLanAddress(): Promise<string | null> {
  return new Promise((resolve) => {
    const socket = createSocket('udp4');
    const finish = (address: string | null) => {
      socket.close();
      resolve(address);
    };
    socket.once('error', () => finish(null));
    socket.connect(53, '8.8.8.8', () => {
      const { address } = socket.address();
      finish(isIPv4(address) && address !== '0.0.0.0' ? address : null);
    });
  });
}
