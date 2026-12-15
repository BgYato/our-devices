import AVFoundation
import CoreTelephony
import ExpoModulesCore
import NetworkExtension

public class DeviceMetricsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DeviceMetrics")

    AsyncFunction("getDeviceMetricsAsync") { (includeWifiSsid: Bool) async -> [String: Any] in
      let volume = AVAudioSession.sharedInstance().outputVolume
      var metrics: [String: Any] = [
        "wifiSsid": NSNull(),
        "audioVolumePercent": Int((volume * 100).rounded()),
        "audioMuted": volume == 0
      ]

      if includeWifiSsid, #available(iOS 14.0, *) {
        let ssid = await withCheckedContinuation {
          (continuation: CheckedContinuation<String?, Never>) in
          NEHotspotNetwork.fetchCurrent { network in
            continuation.resume(returning: network?.ssid)
          }
        }
        if let ssid {
          metrics["wifiSsid"] = ssid
        }
      }

      return metrics
    }

    // Generación de la red de datos (2G-5G). iOS ya no da el nombre del operador ni la señal: quedan en null.
    AsyncFunction("getCellularInfoAsync") { () -> [String: Any] in
      let info = CTTelephonyNetworkInfo()
      var technology: String?
      if #available(iOS 13.0, *), let id = info.dataServiceIdentifier {
        technology = info.serviceCurrentRadioAccessTechnology?[id]
      }
      if technology == nil {
        technology = info.serviceCurrentRadioAccessTechnology?.values.first
      }
      let generation: Any = DeviceMetricsModule.generation(of: technology).map { $0 as Any } ?? NSNull()
      return [
        "operator": NSNull(),
        "generation": generation,
        "signalLevel": NSNull()
      ]
    }
  }

  static func generation(of technology: String?) -> String? {
    guard let technology else { return nil }
    if #available(iOS 14.1, *), technology == CTRadioAccessTechnologyNR || technology == CTRadioAccessTechnologyNRNSA {
      return "5G"
    }
    switch technology {
    case CTRadioAccessTechnologyLTE:
      return "4G"
    case CTRadioAccessTechnologyWCDMA, CTRadioAccessTechnologyHSDPA, CTRadioAccessTechnologyHSUPA,
         CTRadioAccessTechnologyCDMAEVDORev0, CTRadioAccessTechnologyCDMAEVDORevA,
         CTRadioAccessTechnologyCDMAEVDORevB, CTRadioAccessTechnologyeHRPD:
      return "3G"
    case CTRadioAccessTechnologyGPRS, CTRadioAccessTechnologyEdge, CTRadioAccessTechnologyCDMA1x:
      return "2G"
    default:
      return nil
    }
  }
}
