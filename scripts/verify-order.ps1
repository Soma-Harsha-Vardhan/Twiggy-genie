# Run against a local test server. This creates an evaluation account and a simulated order.
param(
    [ValidateRange(1, 65535)][int]$Port = 3000,
    [switch]$HighValue
)

$ErrorActionPreference = 'Stop'
$base = "http://127.0.0.1:$Port/api"
$budget = if ($HighValue) { 5000 } else { 300 }
$profile = @{ diet = 'veg'; allergens = @('peanut'); city = 'Bengaluru'; budget = $budget }
$issued = Invoke-RestMethod "$base/eval/token" -Method Post -ContentType 'application/json' -Body ($profile | ConvertTo-Json)
$headers = @{ Authorization = "Bearer $($issued.token)" }

function Send-GenieRequest([string]$Path, [hashtable]$Body) {
    Invoke-RestMethod "$base/$Path" -Method Post -Headers $headers -ContentType 'application/json' -Body ($Body | ConvertTo-Json -Depth 5)
}

try {
    $filters = @{ minSpiceLevel = 4; priceBelow = 300; maxEtaMinutes = 30 }
    $results = Send-GenieRequest 'search' @{ filters = $filters; sortBy = 'fastestDelivery' }
    $dish = $results.data.restaurants[0].dishes[0]
    if (!$dish) { throw 'No qualifying dish found.' }
    $quantity = 1
    if ($HighValue) {
        # Search was for a single portion. This separate demo uses a larger total budget.
        $quantity = [int][Math]::Floor(2000 / $dish.price) + 1
        if ($quantity -gt 20) { throw 'This dish cannot reach the threshold within the portion limit.' }
        $filters.Remove('priceBelow')
    }
    $null = Send-GenieRequest 'cart/items' @{ dishId = $dish.id; quantity = $quantity; constraints = $filters }
    $cart = Invoke-RestMethod "$base/cart" -Headers $headers
    $cart.data.items | Format-Table dishId, name, unitPrice, quantity, lineTotal | Out-Host
    $preview = (Send-GenieRequest 'orders/preview' @{}).data
    $preview.delivery | Format-Table city, locationSource, etaMinutes | Out-Host
    if ((Read-Host "Place simulated order for INR $($preview.payable)? Type YES") -cne 'YES') { return }
    $result = (Send-GenieRequest 'orders/place' @{ confirmationId = $preview.confirmationId }).data
    if ($result.code -eq 'SECOND_CONFIRMATION_REQUIRED') {
        if ((Read-Host "Second approval for INR $($result.payable)? Type YES again") -cne 'YES') { return }
        $result = (Send-GenieRequest 'orders/place' @{ confirmationId = $result.confirmationId }).data
    }
    if (!$result.id) { throw 'Order was not placed.' }
    $track = Invoke-RestMethod "$base/orders/$($result.id)/track" -Headers $headers
    $track.data | Select-Object id, status, payable, canCancel
    $history = Invoke-RestMethod "$base/orders?page=1&limit=5" -Headers $headers
    $after = Invoke-RestMethod "$base/cart" -Headers $headers
    Write-Host "Orders: $($history.pagination.total). Cart lines after checkout: $($after.data.items.Count)."
} finally {
    $null = Send-GenieRequest 'auth/logout' @{}
}
