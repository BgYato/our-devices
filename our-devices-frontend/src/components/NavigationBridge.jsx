import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { setNavigator } from "../utils/navigate";

/** Permite que código fuera de React (interceptores de axios) navegue con el router. */
export default function NavigationBridge() {
  const navigate = useNavigate();
  useEffect(() => {
    setNavigator(navigate);
  }, [navigate]);
  return null;
}
