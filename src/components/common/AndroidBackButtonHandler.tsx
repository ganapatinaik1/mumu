import { dismissOverlay } from '../../hooks/useBackDismiss';
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { App as CapacitorApp } from '@capacitor/app';

export const AndroidBackButtonHandler = () => {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const handler = CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (dismissOverlay()) return;
      if (canGoBack && window.history.state?.idx > 0) {
        navigate(-1);
      } else if (location.pathname === '/' || location.pathname === '/login') {
        void CapacitorApp.minimizeApp();
      } else {
        navigate('/', { replace: true });
      }
    });

    return () => {
      handler.then((h) => h.remove());
    };
  }, [location.pathname, navigate]);

  return null;
};
