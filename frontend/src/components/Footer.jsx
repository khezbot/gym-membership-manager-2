import { useEffect, useState } from 'react';
import axiosInstance from '../axiosConfig';

// Shows which server answered (instance ID and Availability Zone from /api/health).
// Behind the load balancer, refreshing the page shows the two instances taking turns.
const Footer = () => {
  const [instance, setInstance] = useState(null);

  useEffect(() => {
    axiosInstance
      .get('/api/health')
      .then(({ data }) => setInstance(data.instance))
      .catch(() => setInstance(null));
  }, []);

  return (
    <footer className="text-center text-xs text-gray-500 py-6">
      Gym Membership Manager
      {instance && ` · served by ${instance.instanceId} (${instance.availabilityZone})`}
    </footer>
  );
};

export default Footer;
