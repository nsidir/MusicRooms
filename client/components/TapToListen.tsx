import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

/** Full-cover "Tap to listen" button for when the browser blocks autoplay. */
export default function TapToListen({ onPress }: { onPress: () => void }) {
    return (
        <TouchableOpacity
            onPress={onPress}
            style={{
                position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                backgroundColor: 'rgba(0,0,0,0.75)',
                justifyContent: 'center', alignItems: 'center',
                zIndex: 10
            }}
        >
            <View style={{
                backgroundColor: '#E11D48', paddingHorizontal: 24, paddingVertical: 12,
                borderRadius: 999
            }}>
                <Text style={{ color: 'white', fontWeight: 'bold', fontSize: 16 }}>▶  Tap to listen</Text>
            </View>
        </TouchableOpacity>
    );
}
