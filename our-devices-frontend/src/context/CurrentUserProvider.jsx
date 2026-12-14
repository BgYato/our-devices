import { useCallback, useEffect, useMemo, useState } from "react";
import { getCurrentUser } from "../service/authService";
import { CurrentUserContext } from "./currentUserContext";

export function CurrentUserProvider({ children }) {
  const [user, setUser] = useState(null);

  const updateUser = useCallback((nextUser) => {
    setUser(nextUser);
  }, []);

  useEffect(() => {
    let active = true;
    getCurrentUser()
      .then((currentUser) => {
        if (active) updateUser(currentUser);
      })
      .catch((error) => console.error("No se pudo cargar el usuario actual.", error));
    return () => {
      active = false;
    };
  }, [updateUser]);

  const value = useMemo(() => ({ user, updateUser }), [user, updateUser]);
  return <CurrentUserContext.Provider value={value}>{children}</CurrentUserContext.Provider>;
}
