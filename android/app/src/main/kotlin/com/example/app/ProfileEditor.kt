package com.example.app

import android.graphics.Bitmap
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import androidx.core.graphics.drawable.toBitmap
import coil.imageLoader
import coil.request.*
import kotlinx.coroutines.*
import org.json.JSONObject
import java.io.ByteArrayOutputStream

@Composable internal fun ProfileEditor(person:JSONObject,send:(String,String)->Unit) {
    var name by remember {mutableStateOf(person.optString("draftName"))}
    var bio by remember {mutableStateOf(person.optString("bio"))}
    var preparing by remember {mutableStateOf(false)}
    var photoError by remember {mutableStateOf(false)}
    val busy=preparing || person.optBoolean("busy")
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    val currentSend by rememberUpdatedState(send)
    val picker=rememberLauncherForActivityResult(PickVisualMedia()) { uri ->
        if(uri!=null && uri.scheme=="content") scope.launch {
            preparing=true
            photoError=false
            try {
                val encoded=withContext(Dispatchers.IO) {
                    val request=ImageRequest.Builder(context).data(uri).size(768,768)
                        .memoryCachePolicy(CachePolicy.DISABLED).diskCachePolicy(CachePolicy.DISABLED)
                        .allowHardware(false).build()
                    val bitmap=(context.imageLoader.execute(request) as SuccessResult).drawable.toBitmap()
                    val output=ByteArrayOutputStream()
                    check(bitmap.compress(Bitmap.CompressFormat.JPEG,90,output))
                    Base64.encodeToString(output.toByteArray(),Base64.NO_WRAP)
                }
                currentSend("upload",encoded)
            } catch(e:CancellationException) { throw e }
            catch(_:Exception) { photoError=true }
            finally { preparing=false }
        }
    }
    MuMuBottomSheet("Edit profile",{send("dismiss","")},Modifier.imePadding().verticalScroll(rememberScrollState())) {
        TextButton(enabled=!busy,onClick={picker.launch(PickVisualMediaRequest(PickVisualMedia.ImageOnly))}) {
            Text("Change photo",color=MuMu.muted)
        }
        OutlinedTextField(name,{name=it},Modifier.fillMaxWidth(),enabled=!busy,singleLine=true,label={Text("Display name")})
        OutlinedTextField(bio,{bio=it},Modifier.fillMaxWidth().padding(top=8.dp),enabled=!busy,minLines=2,maxLines=5,label={Text("Bio")})
        val error=if(photoError) "Could not open this photo. Try another image." else person.optString("error")
        if(error.isNotBlank()) Text(error,Modifier.semantics { liveRegion=LiveRegionMode.Polite },color=MaterialTheme.colorScheme.error)
        if(busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        Button(onClick={send("save",JSONObject().put("name",name).put("bio",bio).toString())},
            enabled=!busy,modifier=Modifier.fillMaxWidth().padding(vertical=16.dp)) {Text("Save changes")}
    }
}
