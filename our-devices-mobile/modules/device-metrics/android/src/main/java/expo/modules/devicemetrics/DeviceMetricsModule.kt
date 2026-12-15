package expo.modules.devicemetrics

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.wifi.WifiManager
import android.os.Build
import android.telephony.CellInfo
import android.telephony.CellInfoCdma
import android.telephony.CellInfoGsm
import android.telephony.CellInfoLte
import android.telephony.CellInfoNr
import android.telephony.CellInfoTdscdma
import android.telephony.CellInfoWcdma
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.roundToInt

class DeviceMetricsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DeviceMetrics")

    AsyncFunction("getDeviceMetricsAsync") { includeWifiSsid: Boolean ->
      val context = appContext.reactContext
        ?: throw IllegalStateException("Android context is unavailable.")
      val audioManager =
        context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      val maxVolume = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
      val volume = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
      val wifiSsid = if (includeWifiSsid) readWifiSsid(context) else null

      mapOf(
        "wifiSsid" to wifiSsid,
        "audioVolumePercent" to if (maxVolume > 0) {
          (volume * 100.0 / maxVolume).roundToInt()
        } else {
          null
        },
        "audioMuted" to audioManager.isStreamMute(AudioManager.STREAM_MUSIC),
      )
    }

    /**
     * Datos móviles de la SIM de datos: operador, generación (2G-5G) e intensidad de señal (0-4).
     * No pide permisos: el operador no los necesita; la generación y la señal se leen de la antena a la
     * que está conectado el teléfono, que solo exige la ubicación (si no está concedida, quedan en null).
     * Si la app tuviera READ_PHONE_STATE (no lo pide) se usa el tipo de red de datos, más exacto.
     * El 5G NSA (anclado a una antena 4G) aparece como 4G.
     */
    AsyncFunction("getCellularInfoAsync") {
      val context = appContext.reactContext
        ?: throw IllegalStateException("Android context is unavailable.")
      val telephony = dataTelephony(context)
        ?: return@AsyncFunction mapOf("operator" to null, "generation" to null, "signalLevel" to null)

      val operator = telephony.networkOperatorName?.trim()?.takeIf { it.isNotEmpty() }
      var generation: String? = null
      var signalLevel: Int? = null

      if (granted(context, Manifest.permission.READ_PHONE_STATE)) {
        generation = runCatching { generationOf(telephony.dataNetworkType) }.getOrNull()
      }
      if (granted(context, Manifest.permission.ACCESS_FINE_LOCATION)) {
        val cell = runCatching { telephony.allCellInfo }.getOrNull()?.firstOrNull { it.isRegistered }
        if (cell != null) {
          if (generation == null) generation = generationOf(cell)
          signalLevel = levelOf(cell)
        }
      }
      if (signalLevel == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        signalLevel = runCatching { telephony.signalStrength?.level }.getOrNull()
      }

      mapOf("operator" to operator, "generation" to generation, "signalLevel" to signalLevel)
    }
  }

  private fun granted(context: Context, permission: String) =
    context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

  /** TelephonyManager de la SIM que se usa para datos (en teléfonos con dos SIM). */
  private fun dataTelephony(context: Context): TelephonyManager? {
    val telephony = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager ?: return null
    val subscription = SubscriptionManager.getDefaultDataSubscriptionId()
    if (subscription == SubscriptionManager.INVALID_SUBSCRIPTION_ID) return telephony
    return runCatching { telephony.createForSubscriptionId(subscription) }.getOrDefault(telephony)
  }

  @Suppress("DEPRECATION")
  private fun generationOf(networkType: Int): String? = when (networkType) {
    TelephonyManager.NETWORK_TYPE_NR -> "5G"
    TelephonyManager.NETWORK_TYPE_LTE, TelephonyManager.NETWORK_TYPE_IWLAN -> "4G"
    TelephonyManager.NETWORK_TYPE_UMTS, TelephonyManager.NETWORK_TYPE_HSDPA,
    TelephonyManager.NETWORK_TYPE_HSUPA, TelephonyManager.NETWORK_TYPE_HSPA,
    TelephonyManager.NETWORK_TYPE_HSPAP, TelephonyManager.NETWORK_TYPE_EVDO_0,
    TelephonyManager.NETWORK_TYPE_EVDO_A, TelephonyManager.NETWORK_TYPE_EVDO_B,
    TelephonyManager.NETWORK_TYPE_EHRPD, TelephonyManager.NETWORK_TYPE_TD_SCDMA -> "3G"
    TelephonyManager.NETWORK_TYPE_GPRS, TelephonyManager.NETWORK_TYPE_EDGE,
    TelephonyManager.NETWORK_TYPE_CDMA, TelephonyManager.NETWORK_TYPE_1xRTT,
    TelephonyManager.NETWORK_TYPE_IDEN, TelephonyManager.NETWORK_TYPE_GSM -> "2G"
    else -> null
  }

  private fun generationOf(cell: CellInfo): String? = when {
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && cell is CellInfoNr -> "5G"
    cell is CellInfoLte -> "4G"
    cell is CellInfoWcdma -> "3G"
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && cell is CellInfoTdscdma -> "3G"
    cell is CellInfoGsm || cell is CellInfoCdma -> "2G"
    else -> null
  }

  private fun levelOf(cell: CellInfo): Int? = when {
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && cell is CellInfoNr -> cell.cellSignalStrength.level
    cell is CellInfoLte -> cell.cellSignalStrength.level
    cell is CellInfoWcdma -> cell.cellSignalStrength.level
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && cell is CellInfoTdscdma -> cell.cellSignalStrength.level
    cell is CellInfoGsm -> cell.cellSignalStrength.level
    cell is CellInfoCdma -> cell.cellSignalStrength.level
    else -> null
  }?.takeIf { it in 0..4 }

  @Suppress("DEPRECATION")
  private fun readWifiSsid(context: Context): String? {
    if (
      context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      return null
    }
    val wifiManager =
      context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        ?: return null
    val ssid = wifiManager.connectionInfo?.ssid?.trim('"')?.trim()
    return ssid?.takeIf { it.isNotEmpty() && it != "<unknown ssid>" }
  }
}
