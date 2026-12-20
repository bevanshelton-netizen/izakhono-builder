package africa.izakhono.devicecommand;

interface IDeviceCommandShizukuService {
    String getRuntimeIdentity() = 1;
    String setPackageEnabled(String packageName, boolean enabled) = 2;
    void destroy() = 16777114;
}
