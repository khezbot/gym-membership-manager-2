import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import ProtectedRoute from './components/ProtectedRoute';
import Login from './pages/Login';
import Register from './pages/Register';
import Profile from './pages/Profile';
import Plans from './pages/Plans';
import MyMemberships from './pages/MyMemberships';
import ManagePlans from './pages/admin/ManagePlans';
import MembershipRequests from './pages/admin/MembershipRequests';
import { useAuth } from './context/AuthContext';

const Home = () => {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.role === 'admin' ? '/admin/requests' : '/plans'} replace />;
};

function App() {
  return (
    <Router>
      <Navbar />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
        <Route path="/plans" element={<ProtectedRoute role="member"><Plans /></ProtectedRoute>} />
        <Route path="/my-memberships" element={<ProtectedRoute role="member"><MyMemberships /></ProtectedRoute>} />
        <Route path="/admin/plans" element={<ProtectedRoute role="admin"><ManagePlans /></ProtectedRoute>} />
        <Route path="/admin/requests" element={<ProtectedRoute role="admin"><MembershipRequests /></ProtectedRoute>} />
        <Route path="*" element={<Home />} />
      </Routes>
      <Footer />
    </Router>
  );
}

export default App;
