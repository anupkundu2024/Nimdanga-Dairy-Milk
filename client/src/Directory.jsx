import React from 'react';
import { useLocation } from 'react-router-dom';
import Accounts from './directory/Accounts';
import Settings from './directory/Settings';
import Profile from './directory/Profile';
import './directory.css';

export default function Directory() {
  const { pathname } = useLocation();
  return (
    <div className="directory">
      {pathname === '/profile' ? (
        <Profile />
      ) : pathname === '/settings' ? (
        <Settings />
      ) : (
        <Accounts key={pathname} staff={pathname === '/staff'} />
      )}
    </div>
  );
}
